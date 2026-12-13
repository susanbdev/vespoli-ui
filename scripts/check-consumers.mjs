import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const root = process.cwd();
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const base = read("package-lock.json");
const quality = read("tests/browser/quality/package-lock.json");
const scratch = mkdtempSync(path.join(root, "target", "consumer-"));
const run = (exe, args, cwd) => execFileSync(exe, args, { cwd, encoding: "utf8", timeout: 180000 });
const digest = (data) => createHash("sha256").update(data).digest("hex");
const license = readFileSync("LICENSE", "utf8");
const archives = [];
const entries = [];
const components = read("dist/manifest.json").components.map((c) => c.name);
const names = [...read("package.json").workspaces, "packages/state"];

try {
  for (const dir of names) {
    const manifest = read(dir + "/package.json");
    if (manifest.private) continue;
    const { name, version } = manifest;
    const [pack] = JSON.parse(run("npm", ["pack", path.resolve(dir), "--offline", "--json", "--ignore-scripts"], scratch));
    const archive = path.join(scratch, pack.filename);
    const packed = new Set(pack.files.map((f) => f.path));
    assert.equal(pack.name, name);
    assert.equal(pack.version, version);
    assert.equal(manifest.license, "MIT");
    assert.equal(run("tar", ["-xOzf", archive, "package/LICENSE"], scratch), license);
    assert.ok(packed.has("README.md"), name + " needs a README");
    assert.ok(packed.has(manifest.types.slice(2)), name);
    for (const [entry, spec] of Object.entries(manifest.exports)) {
      if (entry.includes("*")) continue;
      for (const target of typeof spec === "string" ? [spec] : Object.values(spec)) {
        assert.ok(packed.has(target.slice(2)), name + " missing " + target);
      }
      if (typeof spec !== "string") entries.push(name + entry.slice(1));
    }
    if (name === "vespoli-ui") for (const component of components) {
      for (const ext of ["js", "d.ts"]) assert.ok(packed.has("dist/esm/subpaths/" + component + "." + ext));
      entries.push(name + "/" + component);
    }
    archives.push({ name, version, file: "../" + pack.filename, integrity: pack.integrity, peers: manifest.peerDependencies });
    console.log(name, version, pack.files.length, pack.size, digest(readFileSync(archive)));
  }
  assert.equal(archives.length, 7);
  for (const react of [18, 19]) {
    const cwd = path.join(scratch, String(react));
    mkdirSync(cwd);
    const deps = {};
    const records = {};
    // Reuse only registry records from the two immutable npm locks. No
    // workspace links, registry resolution for VUI or inherited aliases.
    for (const [key, item] of Object.entries(base.packages)) {
      if (item.integrity && !item.link) records[key] = item;
    }
    for (const dep of ["@types/node", "undici-types", ...(react === 18
      ? ["react", "react-dom", "@types/react", "@types/react-dom", "@types/prop-types", "scheduler", "loose-envify", "js-tokens"] : [])]) {
      const key = "node_modules/" + dep;
      records[key] = quality.packages[key];
      assert.ok(records[key]?.integrity, key);
    }
    for (const dep of ["react", "react-dom", "@types/react", "@types/react-dom", "@types/node", "typescript",
      "@tanstack/react-query", "ajv", "ajv-formats", "openapi-typescript"]) {
      deps[dep] = records["node_modules/" + dep].version;
    }
    for (const { name, version, file, integrity, peers } of archives) {
      deps[name] = "file:" + file;
      records["node_modules/" + name] = { version, resolved: deps[name], integrity, peerDependencies: peers };
    }
    const manifest = { name: "vui-consumer", type: "module", private: true, dependencies: deps };
    writeFileSync(path.join(cwd, "package.json"), JSON.stringify(manifest));
    writeFileSync(path.join(cwd, "package-lock.json"), JSON.stringify({
      lockfileVersion: 3, requires: true, packages: { "": manifest, ...records }
    }));
    run("npm", ["ci", "--prefer-offline", "--ignore-scripts", "--no-fund", "--no-audit", "--workspaces=false"], cwd);

    const imports = entries.map((entry, i) => 'import * as unit' + i + ' from "' + entry + '";').join("\n");
    writeFileSync(path.join(cwd, "types.tsx"), imports + `
import Button, { Button as Named } from "vespoli-ui/Button";
import { Button as Root, CanvasStage } from "vespoli-ui";
import { defineStore } from "@susanbdev/state";
const useStore = defineStore("visits", { state: () => ({ count: 0 }) });
const view = <Root variant="primary" onClick={e => e.currentTarget.focus()}><Named/><Button/></Root>;
const graph = <CanvasStage buffer={new Float32Array(10)} />;
// @ts-expect-error the distribution must retain the strict style contract
const invalid = <Button style={{color: "red"}} />;
// @ts-expect-error unsupported variants must not become any
const variant = <Button variant="not-a-variant" />;
`);
    run("npm", ["exec", "--offline", "--", "tsc", "--strict", "--noEmit", "--module", "NodeNext",
      "--jsx", "react-jsx", "--target", "es2022", "types.tsx"], cwd);
    writeFileSync(path.join(cwd, "consumer.mjs"), imports + `
import assert from "node:assert/strict";
import { createElement as h, version } from "react";
import { renderToString } from "react-dom/server";
import { Button } from "vespoli-ui";
import Single from "vespoli-ui/Button";
import { compileScssInline, loadStyleManifest } from "@vespoli/styled-compiler";
assert.equal(version.split(".")[0], "${react}");
assert.equal(renderToString(h(Button, null, "Save")), renderToString(h(Single, null, "Save")));
assert.match(renderToString(h(Single, null, "Save")), /type="button"/);
assert.equal(loadStyleManifest().components.length, ${components.length});
assert.match(compileScssInline(".demo { color: red; }", process.cwd()), /color:red/);
`);
    run(process.execPath, ["consumer.mjs"], cwd);
    if (react === 19) {
      run(process.execPath, ["--conditions=react-server", "--input-type=module", "-e", `
        import assert from "node:assert/strict";
        import { Button } from "vespoli-ui";
        import Single from "vespoli-ui/Button";
        assert.equal(Button({ children: "Save" }).type, "button");
        assert.equal(Single({ children: "Save" }).props.children, "Save");
      `], cwd);
    }
    for (const entry of ["vespoli-ui", "vespoli-ui/Button"]) {
      const result = await build({
        absWorkingDir: cwd, stdin: { resolveDir: cwd, contents: `export { Button } from "${entry}";` },
        write: false, bundle: true, treeShaking: true, format: "esm", platform: "browser", minify: true,
        external: ["react"], metafile: true
      });
      const text = result.outputFiles[0].text;
      assert.match(text, /vui-button/);
      assert.doesNotMatch(text, /vui-(?:dialog|table|canvas-stage)|@vespoli\/styled/);
      const modules = Object.keys(result.metafile.inputs);
      assert.ok(modules.every((file) => file === "<stdin>" || file.startsWith("node_modules/vespoli-ui/dist/")), entry);
    }
    console.log("PASS React", deps.react, entries.length, "exports, strict types, SSR, compiler and tree shaking");
  }
} catch (error) {
  if (error.stdout) console.error(error.stdout.slice(0, 2000));
  throw error;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

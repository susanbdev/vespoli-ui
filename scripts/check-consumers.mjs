import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import ts from "typescript";

const root = process.cwd();
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const base = read("package-lock.json");
const quality = read("tests/browser/quality/package-lock.json");
mkdirSync("target", { recursive: true });
const scratch = mkdtempSync(path.join(root, "target", "consumer-"));
const run = (exe, args, cwd) => execFileSync(exe, args, { cwd, encoding: "utf8", timeout: 180000 });
const digest = (data) => createHash("sha256").update(data).digest("hex");
const license = readFileSync("LICENSE", "utf8");
const archives = [];
const entries = [];
const core = process.argv[2] === "--core";
const components = core ? [] : read("dist/manifest.json").components.map((c) => c.name);
const names = [...read("package.json").workspaces, "packages/state", "packages/router"];
const [selected, artifact, ...rest] = process.argv.slice(2);
assert.ok(core ? artifact && rest.length === 1 : !rest.length && (selected === undefined || (artifact && names.includes(selected))));
let testedArtifact = false;

try {
  // Accept two independently built archives, even when they came from different release commits.
  if (core) {
    for (const [id, source] of [["ui", artifact], ["state", rest[0]]]) {
      const file = id + ".tgz";
      const bytes = readFileSync(source);
      writeFileSync(path.join(scratch, file), bytes);
      const metadata = entry => JSON.parse(run("tar", ["-xOzf", file, "package/" + entry], scratch));
      const { name, version, exports, dependencies, peerDependencies } = metadata("package.json");
      assert.equal(name, "@susanbdev/" + id);
      assert.deepEqual(Object.keys(dependencies ?? {}), []);
      assert.deepEqual(Object.keys(peerDependencies), ["react"]);
      for (const [entry, spec] of Object.entries(exports)) {
        if (typeof spec !== "string" && !entry.includes("*")) entries.push(name + entry.slice(1));
      }
      if (id === "ui") {
        const manifest = metadata("dist/manifest.json");
        assert.equal(manifest.version, version);
        for (const { name: component } of manifest.components) entries.push(name + "/" + component);
      }
      const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
      archives.push({ name, version, file: "../" + file, integrity, peers: peerDependencies });
      console.log(name, version, digest(bytes));
    }
  }
  for (const dir of core ? [] : names) {
    const manifest = read(dir + "/package.json");
    if (manifest.private) continue;
    const { name, version } = manifest;
    const [pack] = JSON.parse(run("npm", ["pack", path.resolve(dir), "--offline", "--json", "--ignore-scripts"], scratch));
    const archive = path.join(scratch, pack.filename);
    if (selected === dir) {
      assert.ok(readFileSync(archive).equals(readFileSync(artifact)), "Release bytes differ from consumer install");
      testedArtifact = true;
    }
    const packed = new Set(pack.files.map((f) => f.path));
    assert.equal(pack.name, name);
    assert.equal(pack.version, version);
    if (name === "@susanbdev/styled-compiler") {
      assert.equal(run("tar", ["-xOzf", archive, "package/dist/manifest.json"], scratch),
        readFileSync("dist/manifest.json", "utf8"), "Compiler must carry the matching UI manifest");
    }
    const metadataFiles = name === "@susanbdev/ui"
      ? ["manifest.json", "asset-manifest.json", "tokens-manifest.json", "font-manifest.json"]
      : manifest.exports["./manifest.json"] ? ["manifest.json"] : [];
    for (const file of metadataFiles) {
      const metadata = JSON.parse(run("tar", ["-xOzf", archive, "package/dist/" + file], scratch));
      assert.equal(metadata.version, version, name + " has stale " + file);
      if (name !== "@susanbdev/ui") assert.equal(metadata.package, name);
    }
    assert.equal(manifest.license, "MIT");
    assert.equal(run("tar", ["-xOzf", archive, "package/LICENSE"], scratch), license);
    assert.ok(packed.has("README.md"), name + " needs a README");
    assert.ok(packed.has(manifest.types.slice(2)), name);
    const declared = new Set([name, ...Object.keys(manifest.peerDependencies ?? {}), ...Object.keys(manifest.dependencies ?? {})]);
    for (const file of packed) {
      if (!file.startsWith("dist/") || !/\.(?:js|d\.ts)$/.test(file)) continue;
      const code = readFileSync(path.join(dir, file), "utf8");
      for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
        if (fileName.startsWith(".") || fileName.startsWith("node:")) continue;
        const dep = fileName.split("/").slice(0, fileName.startsWith("@") ? 2 : 1).join("/");
        assert.ok(declared.has(dep), name + "/" + file + " has an undeclared dependency on " + dep);
      }
    }
    for (const [entry, spec] of Object.entries(manifest.exports)) {
      if (entry.includes("*")) continue;
      for (const target of typeof spec === "string" ? [spec] : Object.values(spec)) {
        assert.ok(packed.has(target.slice(2)), name + " missing " + target);
      }
      if (typeof spec !== "string") entries.push(name + entry.slice(1));
    }
    if (name === "@susanbdev/ui") for (const component of components) {
      for (const ext of ["js", "d.ts"]) assert.ok(packed.has("dist/esm/subpaths/" + component + "." + ext));
      entries.push(name + "/" + component);
    }
    archives.push({ name, version, file: "../" + pack.filename, integrity: pack.integrity, peers: manifest.peerDependencies });
    console.log(name, version, pack.files.length, pack.size, digest(readFileSync(archive)));
  }
  assert.equal(archives.length, core ? 2 : 8);
  if (!core && selected !== undefined) assert.ok(testedArtifact, "Release package was not tested");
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
    if (core) {
      const allowed = new Set(["react", "react-dom", "scheduler", "typescript", "@types/react", "@types/react-dom", "csstype",
        ...(react === 18 ? ["loose-envify", "js-tokens", "@types/prop-types"] : [])]);
      for (const key of Object.keys(records)) {
        if (!allowed.has(key.slice("node_modules/".length))) delete records[key];
      }
    }
    for (const dep of ["react", "react-dom", "@types/react", "@types/react-dom", "typescript",
      ...(core ? [] : ["@types/node", "@tanstack/react-query", "ajv", "ajv-formats", "esbuild", "openapi-typescript"])]) {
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

    writeFileSync(path.join(cwd, "boundary.mjs"), `
      import { registerHooks } from "node:module";
      const prefix = new URL("./", import.meta.url).href;
      registerHooks({ resolve(specifier, context, nextResolve) {
        const result = nextResolve(specifier, context);
        if (result.url.startsWith("file:") && !result.url.startsWith(prefix)) {
          throw Error("Consumer resolution escaped the installed packages");
        }
        return result;
      } });
    `);
    const imports = entries.map((entry, i) => 'import * as unit' + i + ' from "' + entry + '";').join("\n");
    writeFileSync(path.join(cwd, "types.tsx"), imports + `
import Button, { Button as Named } from "@susanbdev/ui/Button";
import { Button as Root, CanvasStage } from "@susanbdev/ui";
import { defineStore, type Immutable } from "@susanbdev/state";
import type { RecordSnapshot } from "@susanbdev/state/records";
declare const item: RecordSnapshot<{ id: string; data: { value: number } }>;
const immutable: Immutable<{ value: number }> = item.data;
// @ts-expect-error nested record data must remain readonly
item.data.value = 3;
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
import { Button } from "@susanbdev/ui";
import Single from "@susanbdev/ui/Button";
import { defineStore } from "@susanbdev/state";
const useVisits = defineStore("visits", { state: () => ({ count: 7 }) });
function Visits() { return h(Button, null, useVisits(store => store.count)); }
assert.match(renderToString(h(Visits)), />7</);
assert.equal(version.split(".")[0], "${react}");
assert.equal(renderToString(h(Button, null, "Save")), renderToString(h(Single, null, "Save")));
assert.match(renderToString(h(Single, null, "Save")), /type="button"/);
` + (core ? "" : `
import { compileScssFile, compileScssInline, createVitePlugin, createEsbuildPlugin, emitGlyphFont, loadStyleManifest } from "@susanbdev/styled-compiler";
import { readFileSync, writeFileSync } from "node:fs";
import { generateStandaloneValidators } from "@susanbdev/contracts/codegen";
writeFileSync("sample.scss", ".external { color: blue; }");
assert.match(compileScssFile("sample.scss", true, "."), /color:blue/);
assert.deepEqual(emitGlyphFont("sample.woff2"), readFileSync("sample.woff2"));
const filename = process.cwd() + "/boundary.tsx";
for (const source of [
  'import { Button } from "@susanbdev/ui"; export const Save = () => <Button/>;',
  'import { styled } from "@susanbdev/styled"; export const Save = styled.button\`color: red;\`;'
]) {
  const code = '/* client */ "use client"; ' + source;
  writeFileSync(filename, code);
  const vite = createVitePlugin().transform(code, filename);
  let load;
  createEsbuildPlugin().setup({
    onResolve() {},
    onLoad(options, callback) { if (!options.namespace) load = callback; }
  });
  for (const result of [vite.code, load({ path: filename }).contents]) {
    assert.ok(result.includes("virtual:vui-layers.css"));
    assert.ok(result.indexOf('"use client"') >= 0 && result.indexOf('"use client"') < result.indexOf("import "));
  }
}
assert.equal(generateStandaloneValidators([{ type: "string", minLength: 2 }]).validatorKeys.length, 1);
assert.equal(loadStyleManifest().components.length, ${components.length});
assert.match(compileScssInline(".demo { color: red; }", process.cwd()), /color:red/);
`));
    run(process.execPath, ["--import", "./boundary.mjs", "consumer.mjs"], cwd);
    if (react === 19) {
      run(process.execPath, ["--import", "./boundary.mjs", "--conditions=react-server", "--input-type=module", "-e", `
        import assert from "node:assert/strict";
        import { Button } from "@susanbdev/ui";
        import Single from "@susanbdev/ui/Button";
        assert.equal(Button({ children: "Save" }).type, "button");
        assert.equal(Single({ children: "Save" }).props.children, "Save");
      `], cwd);
    }
    for (const [name, symbol, excluded] of [
      ["@susanbdev/contracts", "s", /\/(?:codegen|conformance)\.js$/],
      ["@susanbdev/lifecycle", "mintLifecycleId", /\/(?:paint|motion|render|operation)\.js$/],
      ["@susanbdev/data", "shouldRetryRequest", /\/(?:query|ssr)\.js$/],
      ["@susanbdev/styled", "t", /\/globals\.js$/],
      ["@susanbdev/styled-compiler", "computeSha256", /\/(?:vite|esbuild|css-builder)\.js$/],
      ["@susanbdev/router", "createRouter", /\/(?:query|react|fs|ssg|vite|esbuild)\.js$/],
      ["@susanbdev/state", "defineStore", /\/records\.js$/]
    ]) {
      if (core && name !== "@susanbdev/state") continue;
      const result = await build({
        absWorkingDir: cwd, stdin: { resolveDir: cwd, contents: `export { ${symbol} } from "${name}";` },
        write: false, bundle: true, treeShaking: true, format: "esm", platform: "node", minify: true,
        external: Object.keys(deps).filter(dep => dep !== name), metafile: true
      });
      const [output] = Object.values(result.metafile.outputs);
      assert.deepEqual(output.exports, [symbol]);
      const files = Object.keys(output.inputs).filter(file => file !== "<stdin>");
      assert.ok(files.length > 0 && files.every(file =>
        file.startsWith("node_modules/" + name + "/dist/") && !excluded.test(file)), name + " retained unrelated modules");
    }
    for (const entry of ["@susanbdev/ui", "@susanbdev/ui/Button"]) {
      const result = await build({
        absWorkingDir: cwd, stdin: { resolveDir: cwd, contents: `export { Button } from "${entry}";` },
        write: false, bundle: true, treeShaking: true, format: "esm", platform: "browser", minify: true,
        external: ["react"], metafile: true
      });
      const text = result.outputFiles[0].text;
      assert.match(text, /vui-button/);
      assert.doesNotMatch(text, /vui-(?:dialog|table|canvas-stage)|@susanbdev\/styled/);
      const modules = Object.keys(result.metafile.inputs);
      assert.ok(modules.every((file) => file === "<stdin>" || file.startsWith("node_modules/@susanbdev/ui/dist/")), entry);
    }
    console.log("PASS React", deps.react, entries.length, "exports, strict types, SSR and tree shaking", core ? "(core only)" : "with compiler");
  }
  if (!core && process.env.PRIVATE_CANDIDATE) {
    const name = "@susanbdev/" + process.env.PRIVATE_CANDIDATE;
    const item = archives.find(entry => entry.name === name);
    assert.ok(item && /-rc\.[1-9]\d*$/.test(item.version), "Expected a tested prerelease");
    const file = path.basename(item.file);
    mkdirSync("target/candidate");
    copyFileSync(path.join(scratch, file), path.join("target/candidate", file));
  }
} catch (error) {
  if (error.stdout) console.error(error.stdout.slice(0, 2000));
  throw error;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

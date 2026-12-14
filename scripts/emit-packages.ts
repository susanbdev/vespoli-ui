import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// Emit declarations against the authored APIs. Never overwrite the statically
// extracted UI JavaScript with a transpilation of the styled templates.
export function emitPackages(root: string, esm: string, components: ReadonlyMap<string, string>): void {
  const names = ["styled", "styled-compiler", "contracts", "lifecycle", "data", "router", "ui"];
  const packages = path.join(root, "packages");
  const output = (name: string) => name === "ui" ? esm : path.join(packages, name, "dist");
  const inputs = names.flatMap((name) => {
    const src = path.join(packages, name, "src");
    return fs.readdirSync(src).filter((file) => /\.tsx?$/.test(file)).sort().map((file) => path.join(src, file));
  });
  const config = ts.readConfigFile(path.join(root, "tsconfig.base.json"), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const program = ts.createProgram(inputs, {
    ...options, rootDir: packages, outDir: path.join(root, "dist", "types"),
    allowImportingTsExtensions: true, rewriteRelativeImportExtensions: true
  });
  const result = program.emit(undefined, (file, contents, _bom, _error, sources) => {
    const source = sources?.[0];
    if (!source || !inputs.includes(source.fileName)) throw Error("Unexpected declaration source: " + file);
    const name = path.relative(packages, source.fileName).split(path.sep)[0]!;
    const declaration = file.endsWith(".d.ts");
    if (!declaration && name !== "styled" && name !== "styled-compiler") return;
    const dir = output(name);
    fs.mkdirSync(dir, { recursive: true });
    let text = contents.replace(/(["'])(\.\.?\/[^"'\n]+)\.tsx?\1/g, "$1$2.js$1");
    if (name === "styled-compiler") text = text.replaceAll("../../styled/src/", "./styled/");
    if (name === "ui") text = text.replaceAll('"@susanbdev/styled"', '"./styled/index.js"');
    fs.writeFileSync(path.join(dir, path.basename(file)), text);
  });
  if (result.emitSkipped || result.diagnostics.length) {
    throw Error(result.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("\n"));
  }
  for (const [name, target] of components) {
    // An isolated runtime (controls/Button.js) shares its public declaration
    // with the authored module (controls.d.ts). Never point at untyped JS.
    const source = target.split("/")[1]!.replace(/\.js$/, "");
    fs.writeFileSync(path.join(esm, "subpaths", name + ".d.ts"),
      `export { ${name}, ${name} as default } from "../${source}.js";\n`);
  }

  // The UI needs only the compile-time types. The plugin also uses token
  // values at build time. Neither package resolves a sibling checkout.
  const compiler = output("styled-compiler");
  for (const dir of [compiler, esm]) {
    fs.mkdirSync(path.join(dir, "styled"), { recursive: true });
    for (const file of fs.readdirSync(output("styled"))) {
      if (dir === compiler || file.endsWith(".d.ts")) {
        fs.copyFileSync(path.join(output("styled"), file), path.join(dir, "styled", file));
      }
    }
  }
  fs.copyFileSync(path.join(root, "dist/manifest.json"), path.join(compiler, "manifest.json"));
  const native = path.join(compiler, "native");
  fs.mkdirSync(path.join(native, "crates/compiler/src"), { recursive: true });
  for (const file of ["Cargo.toml", "Cargo.lock", "crates/compiler/Cargo.toml",
    ...fs.readdirSync(path.join(root, "crates/compiler/src")).filter((f) => f.endsWith(".rs")).map((f) => "crates/compiler/src/" + f)]) {
    fs.copyFileSync(path.join(root, file), path.join(native, file));
  }
}

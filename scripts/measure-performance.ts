import "./require-node.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { build, version as esbuildVersion } from "esbuild";
import type { Plugin } from "esbuild";
import ts from "typescript";
import { compileModule, toKebab } from "../packages/styled-compiler/src/ast-pass.ts";
import type { ComponentAst } from "../packages/styled-compiler/src/ast-pass.ts";
import { buildAgentManifest } from "../packages/styled-compiler/src/css-builder.ts";
import type { ExplicitSpecInput } from "../packages/styled-compiler/src/css-builder.ts";
import type { AssetManifestDoc, ManifestDoc } from "../packages/styled-compiler/src/manifests.ts";
import { FOUNDATION_ORDER, resolveComponentStylesheets } from "../packages/styled-compiler/src/style-retention.ts";
import {
  findMissingWorkloadComponents, PERFORMANCE_BUNDLER, PERFORMANCE_COMPRESSION, PERFORMANCE_WORKLOADS, selectMarginalWorkload
} from "./compare-performance.ts";
import type { AssetMeasurement, ConsumerWorkload, PerformanceMeasurement } from "./compare-performance.ts";

const ROOT_ENTRY = "esm/index.js";
const UI_SOURCE = "packages/ui/src";
const PUBLIC_SUBPATHS = {
  a11y: ["delegateRovingKey", "filterOptions", "moveFocus", "resolveComboboxKey", "resolveNextIndex"],
  canvas: [
    "CanvasStage", "HeatmapCanvas", "RangeBar", "appendSamples", "blitScrollColumn", "connectCanvas",
    "createRingBuffer", "decimateMinMax", "interpolateColumns", "readWindow", "validateWorkerUrl"
  ],
  transitions: [
    "allocateTransitionSlot", "beginAsyncOrigin", "cancelActiveTransition", "clearOrigin", "morphClose", "morphOpen",
    "readOrigin", "recordOrigin", "releaseTransitionSlot", "restoreOriginFocus", "runMotion", "settleAsyncOrigin",
    "trackOrigin", "transitionTo"
  ]
} as const;
const REFERENCE = "packages/ui/REFERENCE.md";
const DOCS = "packages/docs/dist/reference";
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/;
const WORKLOAD_ENTRIES: Record<ConsumerWorkload, string> = {
  button: 'import { Button } from "./esm/index.js"; export const Demo = () => <Button>Save</Button>;',
  table: 'import { Table, TableBody, TableRow, TableCell } from "./esm/index.js"; export const Demo = () => <Table><TableBody><TableRow rowKey="a"><TableCell>Usage</TableCell></TableRow></TableBody></Table>;'
};

function measureBytes(content: Uint8Array) {
  return {
    bytes: content.byteLength,
    gzipBytes: gzipSync(content, { level: PERFORMANCE_COMPRESSION.level }).length,
    sha256: createHash("sha256").update(content).digest("hex")
  };
}

function requirePath(root: string, relative: string, directory: boolean): string {
  const segments = relative.split("/");
  let current = root;
  for (const [index, segment] of segments.entries()) {
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(segment)) {
      throw new Error(`Invalid performance input path: ${relative}`);
    }
    current = path.join(current, segment);
    const stat = fs.lstatSync(current);
    const needsDirectory = index < segments.length - 1 || directory;
    if (needsDirectory ? !stat.isDirectory() : !stat.isFile()) {
      throw new Error(`Invalid performance input file type: ${relative}`);
    }
  }
  return current;
}

function readTree(root: string, relative: string): Map<string, Buffer> {
  const base = requirePath(root, relative, true);
  const files = new Map<string, Buffer>();
  for (const entry of fs.readdirSync(base, { recursive: true, withFileTypes: true })) {
    const key = path.relative(base, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error(`Invalid performance input file type: ${relative}/${key}`);
    files.set(key, fs.readFileSync(requirePath(base, key, false)));
  }
  return files;
}

function readAsset(assets: Map<string, Buffer>, key: string): Buffer {
  const bytes = assets.get(key);
  if (!bytes) throw new Error(`Missing build evidence: ${key}`);
  return bytes;
}

function readStylesheet(files: Map<string, Buffer>, key: string): Buffer {
  const bytes = readAsset(files, key);
  if (!bytes.length) throw new Error(`Empty required stylesheet: ${key}`);
  return bytes;
}

function verifyManifest(files: Map<string, Buffer>): void {
  const manifest = JSON.parse(readAsset(files, "asset-manifest.json").toString("utf8")) as AssetManifestDoc;
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.assets) ||
      manifest.totalAssets !== files.size - 1 || manifest.assets.length !== manifest.totalAssets) {
    throw new Error("Incomplete or incompatible asset manifest");
  }
  const seen = new Set(["asset-manifest.json"]);
  for (const asset of manifest.assets) {
    if (seen.has(asset.path)) throw new Error(`Duplicate asset manifest entry: ${asset.path}`);
    seen.add(asset.path);
    const actual = measureBytes(readAsset(files, asset.path));
    if (asset.bytes !== actual.bytes || asset.gzipBytes !== actual.gzipBytes || asset.sha256 !== actual.sha256) {
      throw new Error(`Asset manifest disagrees with built bytes: ${asset.path}`);
    }
  }
  const styles = measureBytes(readStylesheet(files, "styles.css"));
  if (styles.bytes !== manifest.aggregateCssBytes || styles.gzipBytes !== manifest.aggregateCssGzipBytes) {
    throw new Error("Asset manifest disagrees with aggregate CSS");
  }
}

function confineBundle(files: Map<string, Buffer>): Plugin {
  return {
    name: "verified-dist-files",
    setup(bundler) {
      bundler.onResolve({ filter: /.*/ }, (args) => {
        const scriptImport = args.kind !== "import-rule" && args.kind !== "url-token";
        if (scriptImport && PERFORMANCE_BUNDLER.external.some((name) => name === args.path)) {
          return { path: args.path, external: true };
        }
        const importer = args.namespace === "vui-dist" ? path.posix.dirname(args.importer) : "";
        const key = path.posix.normalize(`${importer ? `${importer}/` : ""}${args.path}`);
        const isScript = /\.[cm]?js$/.test(key);
        const media = args.kind === "url-token" ? key.endsWith(".woff2") : key.endsWith(".css");
        if ((args.path.startsWith("./") || args.path.startsWith("../")) && files.has(key) &&
            (scriptImport ? isScript : media)) {
          return { path: key, namespace: "vui-dist", sideEffects: !isScript };
        }
        return { errors: [{ text: `Unexpected bundle dependency: ${JSON.stringify(args.path)}` }] };
      });
      bundler.onLoad({ filter: /.*/, namespace: "vui-dist" }, ({ path: key }) => ({
        contents: readAsset(files, key),
        loader: key.endsWith(".css") ? "css" : key.endsWith(".woff2") ? PERFORMANCE_BUNDLER.fontLoader : "js"
      }));
    }
  };
}

async function bundle(entry: string, kind: "js" | "css", plugin: Plugin) {
  const { bundle, format, platform, target, minify, treeShaking, jsx, nodeEnv } = PERFORMANCE_BUNDLER;
  const result = await build({
    bundle, format, platform, target, minify, treeShaking, jsx,
    define: { "process.env.NODE_ENV": JSON.stringify(nodeEnv) },
    tsconfigRaw: { compilerOptions: {} },
    stdin: { contents: entry, loader: kind === "js" ? "jsx" : "css" },
    outdir: "vui-performance",
    logLevel: "silent",
    write: false,
    metafile: true,
    plugins: [plugin]
  });
  const output = result.outputFiles.find((file) => file.path.endsWith(`.${kind}`));
  if (!output || result.warnings.length || result.outputFiles.some((file) =>
    file !== output && (kind !== "css" || !file.path.endsWith(".woff2")))) {
    throw new Error(`Unexpected consumer ${kind} outputs or bundler warnings`);
  }
  const metadata = Object.entries(result.metafile.outputs).find(([file]) => file.endsWith(`.${kind}`))?.[1];
  if (!metadata || (kind === "js" && !metadata.exports)) throw new Error(`Missing ${kind} bundle metadata`);
  return { content: output.contents, exports: metadata.exports ?? [] };
}

function splitCssAsset(specifier: string, packageName: string): string {
  const relative = specifier.slice(packageName.length + 1);
  if (!specifier.startsWith(packageName + "/") || !/^css\/[A-Za-z0-9_.-]+\.css$/.test(relative)) {
    throw new Error(`Invalid CSS asset: ${specifier}`);
  }
  return relative;
}

function readSourceExports(root: string) {
  const index = requirePath(root, `${UI_SOURCE}/index.ts`, false);
  const source = ts.createSourceFile("index.ts", fs.readFileSync(index, "utf8"), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const exports = new Map<string, { file: string; identifier: string }>();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
        throw new Error("Expected explicit named runtime exports in the UI source index");
      }
      const specifier = statement.moduleSpecifier;
      const file = specifier && ts.isStringLiteral(specifier) ? specifier.text : "./index.ts";
      if (!/^\.\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.tsx?$/.test(file)) {
        throw new Error("Expected a local TypeScript source module in the UI source index");
      }
      for (const element of statement.exportClause.elements) {
        if (element.isTypeOnly) continue;
        if (exports.has(element.name.text)) throw new Error(`Duplicate UI runtime export: ${element.name.text}`);
        exports.set(element.name.text, { file: file.slice(2), identifier: (element.propertyName ?? element.name).text });
      }
    } else if (ts.isExportAssignment(statement) ||
      (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))) {
      if (!ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) {
        throw new Error("Expected explicit named runtime exports in the UI source index");
      }
    }
  }
  return exports;
}

function readStyleGraph(root: string, source: ReturnType<typeof readSourceExports>, components: readonly string[]): ManifestDoc {
  const modules = new Map<string, Map<string, string>>();
  const classOwners = new Map(components.map((name) => [`vui-${toKebab(name)}`, name]));
  for (const name of components) {
    const { file, identifier } = source.get(name)!;
    const exports = modules.get(file) ?? new Map();
    exports.set(identifier, name);
    modules.set(file, exports);
  }
  const sources = new Map([...modules.keys()].map((file) => {
    const filename = path.resolve(requirePath(root, `${UI_SOURCE}/${file}`, false));
    return [filename, ts.createSourceFile(filename, fs.readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true)] as const;
  }));
  const options = { noLib: true, noResolve: true, jsx: ts.JsxEmit.Preserve };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (file) => sources.get(file);
  host.fileExists = (file) => sources.has(file);
  host.readFile = (file) => sources.get(file)?.text;
  const checker = ts.createProgram([...sources.keys()], options, host).getTypeChecker();
  const styled: ComponentAst[] = [];
  const composed: ExplicitSpecInput[] = [];
  for (const [file, exports] of modules) {
    const syntax = sources.get(path.resolve(root, UI_SOURCE, file))!;
    const stem = path.posix.basename(file, path.posix.extname(file));
    const compiled = compileModule(syntax.text, stem, { isUiPackage: true });
    if (compiled.diagnostics.length) throw new Error(`Cannot derive the stylesheet graph for ${file}`);
    styled.push(...compiled.components);
    const declarations = syntax.statements.flatMap<ts.FunctionDeclaration | ts.VariableDeclaration>((statement) =>
      ts.isFunctionDeclaration(statement) ? [statement] : ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []);
    const componentNames = new Map<ts.Symbol, string>();
    for (const { name } of declarations) {
      if (!name || !ts.isIdentifier(name)) continue;
      const component = exports.get(name.text);
      const symbol = checker.getSymbolAtLocation(name);
      if (component && symbol) componentNames.set(symbol, component);
    }
    for (const statement of syntax.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
          !statement.moduleSpecifier.text.startsWith(".") || statement.importClause?.isTypeOnly) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const target = modules.get(path.posix.join(path.posix.dirname(file), statement.moduleSpecifier.text));
      for (const binding of bindings.elements) {
        const name = target?.get((binding.propertyName ?? binding.name).text);
        const symbol = checker.getSymbolAtLocation(binding.name);
        if (name && symbol && !binding.isTypeOnly) componentNames.set(symbol, name);
      }
    }
    function resolveComponent(tag: ts.Identifier): string | undefined {
      const seen = new Set<ts.Symbol>();
      let symbol = checker.getSymbolAtLocation(tag);
      while (symbol && !seen.has(symbol)) {
        const component = componentNames.get(symbol);
        if (component) return component;
        const declaration = symbol.valueDeclaration;
        if (!declaration || !ts.isVariableDeclaration(declaration) ||
            !declaration.initializer || !ts.isIdentifier(declaration.initializer)) return undefined;
        seen.add(symbol);
        symbol = checker.getSymbolAtLocation(declaration.initializer);
      }
      return undefined;
    }
    for (const declaration of declarations) {
      const name = declaration.name && ts.isIdentifier(declaration.name) ? exports.get(declaration.name.text) : undefined;
      if (!name) continue;
      const dependencies = new Set<string>();
      const visit = (node: ts.Node): void => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ts.isIdentifier(node.tagName)) {
          const dependency = resolveComponent(node.tagName);
          if (dependency && dependency !== name) dependencies.add(dependency);
        }
        if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === "className") {
          const value = node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
          if (value && ts.isStringLiteralLike(value)) {
            for (const css of value.text.split(/\s+/)) {
              const dependency = classOwners.get(css.split("--")[0]!);
              if (dependency && dependency !== name) dependencies.add(dependency);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(declaration);
      composed.push({ name, module: stem, tag: "", styleProps: [], scssVars: [], composedComponents: [...dependencies] });
    }
  }
  return buildAgentManifest(styled, composed).manifest;
}

function readPublication(root: string, files: Map<string, Buffer>) {
  const published = readTree(root, "packages/ui/dist");
  if (published.size !== files.size || [...published].some(([key, bytes]) => !files.get(key)?.equals(bytes))) {
    throw new Error("Package distribution disagrees with root build evidence");
  }
  const metadata = JSON.parse(fs.readFileSync(requirePath(root, "packages/ui/package.json", false), "utf8"));
  if (!["vespoli-ui", "@susanbdev/ui"].includes(metadata.name) || metadata.type !== "module" || metadata.main !== `./dist/${ROOT_ENTRY}` ||
      metadata.browser !== undefined || metadata.module !== undefined ||
      JSON.stringify(metadata.sideEffects) !== JSON.stringify(["*.css", "*.scss"])) {
    throw new Error("Measurement assumptions disagree with UI package metadata");
  }
  const patterns = new Set([
    "./dist/css/*.css", "./dist/scss/components/_*.scss", "./dist/scss/_*.scss",
    "./dist/fonts/*", "./dist/manifests/*", "./dist/esm/subpaths/*.js"
  ]);
  const exports = new Map<string, string[]>();
  const types = new Map<string, string>();
  function recordType(name: string, target: unknown): void {
    if (typeof target !== "string" || !/^\.\/(?:src|dist)\/.+\.(?:[cm]?ts|tsx)$/.test(target)) {
      throw new Error(`Invalid published UI type export: ${name}`);
    }
    types.set(name, target.slice(2));
  }
  recordType("package.json", metadata.types);
  for (const [name, value] of Object.entries(metadata.exports ?? {})) {
    if (value && typeof value === "object" && Object.hasOwn(value, "types")) {
      recordType(name, (value as { types: unknown }).types);
    }
    const targets = typeof value === "string" ? [value] : Object.entries(value ?? {})
      .filter(([condition]) => condition !== "types").map(([, target]) => target);
    if (targets.some((target) => typeof target !== "string" ||
        (target !== "./REFERENCE.md" && !patterns.has(target) &&
          (!target.startsWith("./dist/") || !files.has(target.slice("./dist/".length)))))) {
      throw new Error(`Unmeasured package export: ${JSON.stringify(name)}`);
    }
    exports.set(name, targets as string[]);
  }
  for (const [name, entry] of [
    [".", `./dist/${ROOT_ENTRY}`], ["./*", "./dist/esm/subpaths/*.js"],
    ["./styles.css", "./dist/styles.css"], ["./css/*.css", "./dist/css/*.css"]
  ] as const) {
    const targets = exports.get(name);
    if (!targets?.length || targets.some((target) => target !== entry)) {
      throw new Error(`Measurement entry point disagrees with package export: ${name}`);
    }
  }
  if (!types.has(".")) throw new Error("Missing published UI type export: .");
  return { exports, types, packageName: String(metadata.name) };
}

function verifyPackedFiles(root: string, files: ReadonlyMap<string, Buffer>, types: ReadonlyMap<string, string>) {
  const packageDir = path.resolve(requirePath(root, "packages/ui", true));
  const scratch = fs.mkdtempSync(path.join(import.meta.dirname, ".performance-pack-"));
  const settings = [
    "--prefix", scratch, "--cache", path.join(scratch, "cache"),
    "--userconfig", path.join(scratch, "user.npmrc"), "--globalconfig", path.join(scratch, "global.npmrc"),
    "--offline", "--ignore-scripts", "--logs-max=0", "--update-notifier=false"
  ];
  const options = {
    cwd: scratch,
    encoding: "utf8" as const,
    env: { PATH: [path.dirname(process.execPath), process.env.PATH].filter(Boolean).join(path.delimiter) },
    maxBuffer: 16 * 1024 * 1024
  };
  try {
    const [result] = JSON.parse(execFileSync("npm", ["pack", ...settings, "--dry-run", "--json", "--", packageDir], options));
    const packed = new Map<string, number>(result.files.map((file: { path: string; size: number }) => [file.path, file.size]));
    const sources = readTree(root, UI_SOURCE);
    const expected = new Map([
      ...[...files].map(([file, bytes]) => [`dist/${file}`, bytes.length] as const),
      ...[...sources].map(([file, bytes]) => [`src/${file}`, bytes.length] as const),
      ["REFERENCE.md", fs.statSync(requirePath(root, REFERENCE, false)).size] as const
    ]);
    for (const [file, size] of expected) {
      if (packed.get(file) !== size) throw new Error(`Packed UI package is missing or changed: ${file}`);
    }
    for (const [name, file] of types) {
      if (!packed.has(file)) throw new Error(`Packed UI type export is missing: ${name} -> ${file}`);
    }
    const extras = new Map<string, Buffer>();
    for (const [file, size] of packed) {
      if (expected.has(file)) continue;
      if (/(?:^|\/)(?:node_modules|vendor|tmp)(?:\/|$)|(?:^|\/)target\/[^/]+\/deps(?:\/|$)/.test(file)) {
        throw new Error(`Unexpected packed UI path: ${file}`);
      }
      const bytes = fs.readFileSync(requirePath(packageDir, file, false));
      if (bytes.length !== size) throw new Error(`Packed UI package is missing or changed: ${file}`);
      extras.set(file, bytes);
    }
    const npm = execFileSync("npm", [...settings, "--version"], options).trim();
    return { npm, extras };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function verifyPublishedPaths(root: string, packageName: string, entries: ReadonlyMap<string, readonly string[]>): Promise<void> {
  const resolveDir = path.resolve(root, "packages/ui");
  const { bundle, format } = PERFORMANCE_BUNDLER;
  const platforms = [PERFORMANCE_BUNDLER.platform, "node"] as const;
  await Promise.all(platforms.map((platform) => build({
    bundle, format, platform, conditions: platform === "node" ? [] : undefined,
    tsconfigRaw: { compilerOptions: {} },
    stdin: { contents: "" },
    logLevel: "silent",
    write: false,
    plugins: [{
      name: "published-paths",
      setup(bundler) {
        bundler.onStart(async () => {
          const errors = await Promise.all([...entries].map(async ([name, targets]) => {
            const specifier = `${packageName}${name.slice(1)}`;
            const expected = new Set(targets.map((target) => path.resolve(resolveDir, target)));
            const kinds = platform === "browser" && targets[0]?.endsWith(".css")
              ? ["import-statement", "import-rule"] as const
              : ["import-statement"] as const;
            const results = await Promise.all(kinds.map((kind) => bundler.resolve(specifier, { resolveDir, kind })));
            if (results.every((result) => !result.external && !result.errors.length && expected.has(result.path))) {
              return [];
            }
            return [{ text: `Measurement entry point disagrees with package export: ${name} (${platform})` }];
          }));
          return { errors: errors.flat() };
        });
      }
    }]
  })));
}

function verifyComponentSubpath(files: Map<string, Buffer>, packageName: string, name: string, sourceFile: string): void {
  const file = `esm/subpaths/${name}.js`;
  const syntax = ts.createSourceFile(file, readAsset(files, file).toString("utf8"), ts.ScriptTarget.Latest);
  const [declaration] = syntax.statements;
  const stem = path.posix.basename(sourceFile, path.posix.extname(sourceFile));
  const expectedTargets = [`../${stem}.js`, `../${stem}/${name}.js`];
  if (syntax.statements.length !== 1 || !declaration || !ts.isExportDeclaration(declaration) ||
      declaration.isTypeOnly || declaration.attributes ||
      !declaration.moduleSpecifier || !ts.isStringLiteral(declaration.moduleSpecifier) ||
      !expectedTargets.includes(declaration.moduleSpecifier.text) ||
      !declaration.exportClause || !ts.isNamedExports(declaration.exportClause)) {
    throw new Error(`Invalid component subpath bindings: ${packageName}/${name}`);
  }
  const exports = declaration.exportClause.elements;
  if (exports.length !== 2 || exports.some((entry) => entry.isTypeOnly || (entry.propertyName ?? entry.name).text !== name) ||
      !exports.some((entry) => entry.name.text === name) || !exports.some((entry) => entry.name.text === "default")) {
    throw new Error(`Invalid component subpath bindings: ${packageName}/${name}`);
  }
  readAsset(files, path.posix.join(path.posix.dirname(file), declaration.moduleSpecifier.text));
}

export async function measurePerformance(root: string, revision: string, rustc: string, cargo: string): Promise<PerformanceMeasurement> {
  if (!/^[a-f0-9]{40}$/.test(revision) || !/^rustc \S/.test(rustc) || !/^cargo \S/.test(cargo)) {
    throw new Error("Provide a full revision SHA and the build's rustc and cargo version outputs");
  }
  const files = readTree(root, "dist");
  verifyManifest(files);
  const { exports, types, packageName } = readPublication(root, files);

  const manifest = JSON.parse(readAsset(files, "manifest.json").toString("utf8")) as ManifestDoc;
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.components) ||
      !Array.isArray(manifest.foundations) || manifest.componentCount !== manifest.components.length) {
    throw new Error("Incomplete or incompatible component manifest");
  }
  const components = manifest.components.map(({ name }) => name).sort();
  const subpaths = [...files.keys()].filter((file) => /^esm\/subpaths\/[^/]+\.js$/.test(file)).sort();
  const plugin = confineBundle(files);
  const aggregate = await bundle(`export * from "./${ROOT_ENTRY}";`, "js", plugin);
  const source = readSourceExports(root);
  const sourceExports = [...source.keys()].sort();
  if (JSON.stringify(sourceExports) !== JSON.stringify(aggregate.exports.sort())) {
    throw new Error("Built runtime exports disagree with the UI source index");
  }
  const publicComponents = sourceExports.filter((name) => COMPONENT.test(name));
  if (new Set(components).size !== components.length || components.some((name) => !COMPONENT.test(name)) ||
      JSON.stringify(components) !== JSON.stringify(publicComponents) ||
      JSON.stringify(subpaths) !== JSON.stringify(components.map((name) => `esm/subpaths/${name}.js`))) {
    throw new Error("Component inventory disagrees with emitted package exports");
  }
  const publicPaths = new Map<string, readonly string[]>([
    [".", [`./dist/${ROOT_ENTRY}`]],
    ["./styles.css", ["./dist/styles.css"]],
    ["./scss", ["./dist/scss/index.scss"]],
    ["./REFERENCE.md", ["./REFERENCE.md"]]
  ]);
  for (const name of ["manifest.json", "tokens-manifest.json", "asset-manifest.json", "font-manifest.json"]) {
    publicPaths.set(`./${name}`, [`./dist/${name}`]);
  }
  for (const [name, compatible] of Object.entries(PUBLIC_SUBPATHS)) {
    const targets = exports.get(`./${name}`);
    if (!targets?.length || targets.some((target) => !/^\.\/dist\/.+\.[cm]?js$/.test(target))) {
      throw new Error(`Missing public runtime entry: ${packageName}/${name}`);
    }
    if (!types.has(`./${name}`)) throw new Error(`Missing published UI type export: ./${name}`);
    for (const target of new Set(targets)) {
      const result = await bundle(`export * from ${JSON.stringify(target.replace(/^\.\/dist\//, "./"))};`, "js", plugin);
      if (compatible.some((symbol) => !result.exports.includes(symbol)) || result.exports.some((symbol) => !source.has(symbol))) {
        throw new Error(`Built runtime exports disagree with the UI source: ${packageName}/${name}`);
      }
    }
    publicPaths.set(`./${name}`, targets);
  }
  for (const name of components) {
    publicPaths.set(`./${name}`, [`./dist/esm/subpaths/${name}.js`]);
  }
  for (const file of files.keys()) {
    const targets = [`./dist/${file}`];
    const partial = /^scss\/(components\/)?_([^/]+\.scss)$/.exec(file);
    if (partial) {
      const exported = `./scss/${partial[1] ?? ""}${partial[2]}`;
      publicPaths.set(exported, targets);
      publicPaths.set(exported.slice(0, -5), targets);
    } else if (file.startsWith("css/") && file.endsWith(".css")) {
      publicPaths.set(`./${file}`, targets);
      publicPaths.set(`./${file.slice(0, -4)}`, targets);
    } else if (file.startsWith("fonts/") || file.startsWith("manifests/")) {
      publicPaths.set(`./${file}`, targets);
    }
  }
  await verifyPublishedPaths(root, packageName, publicPaths);
  const { npm, extras } = verifyPackedFiles(root, files, types);

  const styleGraph = readStyleGraph(root, source, components);
  // The graph is derived by the reviewing harness. Check paths relative to
  // its prefix, then enforce the revision's exact prefix on built assets.
  const graphName = styleGraph.foundations[0]!.cssAsset.split("/css/")[0]!;
  if (!["vespoli-ui", "@susanbdev/ui"].includes(graphName)) throw new Error("Unknown style graph");
  const styleDependencies = new Map(styleGraph.components.map(({ name, cssDependencies }) =>
    [name, cssDependencies.map((asset) => packageName + "/" + splitCssAsset(asset, graphName))]));
  const cssFiles = new Set<string>();
  for (const component of manifest.components) {
    const css = `css/${component.name}.css`;
    const publishedSubpath = exports.get(`./${component.name}`);
    verifyComponentSubpath(files, packageName, component.name, source.get(component.name)!.file);
    if (component.cssAsset !== `${packageName}/${css}` || component.importPath !== `${packageName}/${component.name}` ||
        !Array.isArray(component.cssDependencies) || !component.cssDependencies.includes(component.cssAsset) ||
        publishedSubpath?.some((target) => target !== `./dist/esm/subpaths/${component.name}.js`)) {
      throw new Error(`Inconsistent public component assets: ${component.name}`);
    }
    if (JSON.stringify(styleDependencies.get(component.name)) !== JSON.stringify(component.cssDependencies)) {
      throw new Error(`Built stylesheet dependencies disagree with UI source: ${component.name}`);
    }
    for (const dependency of component.cssDependencies) readStylesheet(files, splitCssAsset(dependency, packageName));
    cssFiles.add(css);
  }
  for (const id of FOUNDATION_ORDER) {
    const entries = manifest.foundations.filter((foundation) => foundation.id === id);
    if (entries.length !== 1 || entries[0]?.cssAsset !== `${packageName}/css/${id}.css`) {
      throw new Error(`Missing or inconsistent foundation: ${id}`);
    }
    readStylesheet(files, `css/${id}.css`);
  }
  const styleEntries = ["styles.css", ...FOUNDATION_ORDER.map((id) => `css/${id}.css`), ...cssFiles];
  await bundle(styleEntries.map((file) => `@import ${JSON.stringify(`./${file}`)};`).join("\n"), "css", plugin);

  function record(id: string, kind: AssetMeasurement["kind"], bytes: Uint8Array, consumerBaselineId?: string): AssetMeasurement {
    return { id, kind, ...measureBytes(bytes), ...(consumerBaselineId ? { consumerBaselineId } : {}) };
  }

  const assets = [
    record("aggregate:css", "aggregate", readAsset(files, "styles.css")),
    record("aggregate:js", "aggregate", aggregate.content),
    record(`reference:${REFERENCE}`, "reference", fs.readFileSync(requirePath(root, REFERENCE, false))),
    ...[...extras].map(([file, bytes]) => record(`asset:package/${file}`, "shared", bytes))
  ];
  const componentScss = new Map(components.map((name) => [`scss/components/_${toKebab(name)}.scss`, name]));
  for (const [key, bytes] of files) {
    if (key !== "styles.css" && !cssFiles.has(key)) {
      const component = componentScss.get(key) ?? /^esm\/[^/]+\/([^/]+)\.js$/.exec(key)?.[1]
        ?? /^manifests\/([^/]+)\.json$/.exec(key)?.[1];
      if (component && components.includes(component)) {
        assets.push(record(`component:${component}:asset:${key}`, "component", bytes));
      } else {
        assets.push(record(`asset:${key}`, "shared", bytes));
      }
    }
  }
  const references = readTree(root, DOCS);
  for (const name of ["INDEX.md", "contracts.md", "data.md", "lifecycle.md", "tokens.md", ...components.map((name) => `components/${name}.md`)]) {
    if (readAsset(references, name).length === 0) throw new Error(`Empty reference: ${name}`);
  }
  for (const [key, bytes] of references) assets.push(record(`reference:${DOCS}/${key}`, "reference", bytes));

  const missing = findMissingWorkloadComponents(new Set(components));
  async function measureWorkload(workload: ConsumerWorkload, extra?: string) {
    if (missing[workload].length) return;
    const fixture = PERFORMANCE_WORKLOADS[workload];
    const names = extra ? [...fixture, extra] : fixture;
    const cssEntry = resolveComponentStylesheets(names, { foundations: FOUNDATION_ORDER, manifest: styleGraph })
      .map((asset) => `@import "./${splitCssAsset(asset, graphName)}";`).join("\n");
    const extraExport = extra ? `\nexport { ${extra} as Extra } from "./${ROOT_ENTRY}";` : "";
    const [js, css] = await Promise.all([bundle(WORKLOAD_ENTRIES[workload] + extraExport, "js", plugin), bundle(cssEntry, "css", plugin)]);
    const id = extra ? `consumer:marginal:${extra}` : `consumer:${workload}`;
    assets.push(
      record(`${id}:js`, "consumer", js.content, extra ? `consumer:${workload}:js` : undefined),
      record(`${id}:css`, "consumer", css.content, extra ? `consumer:${workload}:css` : undefined)
    );
  }

  await Promise.all([measureWorkload("button"), measureWorkload("table")]);
  for (const name of components) {
    const [js] = await Promise.all([
      bundle(`export { default } from "./esm/subpaths/${name}.js";`, "js", plugin),
      measureWorkload(selectMarginalWorkload(name), name)
    ]);
    assets.push(
      record(`component:${name}:css`, "component", readAsset(files, `css/${name}.css`)),
      record(`component:${name}:js`, "component", js.content)
    );
  }

  const lock = JSON.parse(fs.readFileSync(requirePath(root, "package-lock.json", false), "utf8"));
  const sass = lock.packages?.["node_modules/sass"]?.version;
  const typescript = lock.packages?.["node_modules/typescript"]?.version;
  if (typeof sass !== "string" || typeof typescript !== "string") throw new Error("Missing locked Sass or TypeScript build tool version");
  return {
    revision,
    configuration: {
      compression: PERFORMANCE_COMPRESSION,
      bundler: PERFORMANCE_BUNDLER,
      toolchain: { node: process.versions.node, npm, zlib: process.versions.zlib, esbuild: esbuildVersion, rustc, cargo, sass, typescript }
    },
    components,
    assets: assets.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, revision, rustc, cargo] = process.argv.slice(2);
  if (!root || !revision || !rustc || !cargo) {
    throw new Error("Usage: node scripts/measure-performance.ts CHECKOUT FULL_SHA RUSTC_VERSION CARGO_VERSION");
  }
  process.stdout.write(JSON.stringify(await measurePerformance(path.resolve(root), revision, rustc, cargo), null, 2) + "\n");
}

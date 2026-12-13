import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { buildAssetManifest } from "../../packages/styled-compiler/src/css-builder.ts";
import { measurePerformance } from "../../scripts/measure-performance.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURE_REVISION = "a".repeat(40);

function measureFixture(root: string) {
  return measurePerformance(root, FIXTURE_REVISION, "rustc test-fixture", "cargo test-fixture");
}

function copyFixture(test: TestContext): string {
  const fixture = fs.mkdtempSync(path.join(ROOT, ".performance-fixture-"));
  test.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  for (const file of [
    "dist", "package-lock.json", "packages/docs/dist/reference", "packages/ui/dist",
    "packages/ui/package.json", "packages/ui/REFERENCE.md", "packages/ui/src"
  ]) {
    const dest = path.join(fixture, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(path.join(ROOT, file), dest, { recursive: true });
  }
  return fixture;
}

function replaceArtifact(fixture: string, filename: string, content: string): void {
  const dist = path.join(fixture, "dist");
  const manifest = "asset-manifest.json";
  fs.writeFileSync(path.join(dist, filename), content);
  fs.writeFileSync(path.join(dist, manifest), JSON.stringify(buildAssetManifest(dist)));
  for (const file of [filename, manifest]) {
    fs.copyFileSync(path.join(dist, file), path.join(fixture, "packages/ui/dist", file));
  }
}

it("measures actual shipped bytes and identifies separate standalone and consumer measurements", async () => {
  const evidence = await measureFixture(ROOT);
  const records = new Map(evidence.assets.map((asset) => [asset.id, asset]));
  const aggregateCss = fs.readFileSync(path.join(ROOT, "dist/styles.css"));
  assert.deepEqual(evidence.configuration.compression, { algorithm: "gzip", level: 9 });
  assert.equal(records.get("aggregate:css")?.gzipBytes, gzipSync(aggregateCss, { level: 9 }).length);
  assert.equal(records.get("aggregate:css")?.bytes, aggregateCss.length);
  assert.deepEqual([...records.keys()], [...records.keys()].sort());
  assert.equal(records.size, evidence.assets.length);
  for (const name of evidence.components) {
    assert.ok(records.has(`component:${name}:css`), name);
    assert.ok(records.has(`component:${name}:js`), name);
    assert.ok(records.has(`component:${name}:asset:esm/subpaths/${name}.js`), name);
  }
  const manifestBytes = fs.readFileSync(path.join(ROOT, "dist/asset-manifest.json"));
  const assetManifest = records.get("asset:asset-manifest.json");
  assert.ok(assetManifest);
  assert.equal(assetManifest.kind, "shared");
  assert.equal(assetManifest.bytes, manifestBytes.length);
  assert.equal(assetManifest.gzipBytes, gzipSync(manifestBytes, { level: 9 }).length);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  for (const { path: file } of manifest.assets as { path: string }[]) {
    const componentCss = /^css\/([A-Z][A-Za-z0-9]*)\.css$/.exec(file)?.[1];
    assert.ok(file === "styles.css" || records.has(`asset:${file}`) ||
      (componentCss && records.has(`component:${componentCss}:css`)) ||
      evidence.assets.some(({ id }) => id.endsWith(`:asset:${file}`)), file);
  }
  const marginal = records.get("consumer:marginal:Button:js");
  assert.equal(marginal?.consumerBaselineId, "consumer:table:js");
  assert.notEqual(marginal?.sha256, records.get("component:Button:js")?.sha256);
});

it("rejects a component omitted from the built inventory but still present in the source index", async (test) => {
  const fixture = copyFixture(test);
  fs.appendFileSync(path.join(fixture, "packages/ui/src/index.ts"), '\nexport { FixturePrimitive } from "./layout.tsx";\n');
  await assert.rejects(measureFixture(fixture), /Built runtime exports disagree with the UI source index/);
});

it("rejects omitted inherited or composed CSS despite matching published files and asset digests", async (test) => {
  const fixture = copyFixture(test);
  const dist = path.join(fixture, "dist");
  const original = fs.readFileSync(path.join(dist, "manifest.json"), "utf8");
  for (const name of ["IconButton", "FacetList", "Pagination"]) {
    const manifest = JSON.parse(original);
    const component = manifest.components.find((component: { name: string }) => component.name === name);
    assert.ok(component.cssDependencies.length > 1, name);
    component.cssDependencies = [component.cssAsset];
    replaceArtifact(fixture, "manifest.json", JSON.stringify(manifest));
    await assert.rejects(measureFixture(fixture), new RegExp(`Built stylesheet dependencies disagree with UI source: ${name}`));
  }
});

it("rejects a changed or omitted component subpath binding even with matching asset digests", async (test) => {
  const fixture = copyFixture(test);
  for (const exports of ["Button, IconButton as default", "Button as default"]) {
    replaceArtifact(fixture, "esm/subpaths/Button.js", `export { ${exports} } from "../controls.js";\n`);
    await assert.rejects(measureFixture(fixture), /Invalid component subpath bindings: @susanbdev\/ui\/Button/);
  }
});

it("requires an explicit public a11y subpath even when the JS file remains", async (test) => {
  const fixture = copyFixture(test);
  const file = path.join(fixture, "packages/ui/package.json");
  const metadata = JSON.parse(fs.readFileSync(file, "utf8"));
  delete metadata.exports["./a11y"];
  fs.writeFileSync(file, JSON.stringify(metadata));
  await assert.rejects(measureFixture(fixture), /Missing public runtime entry: @susanbdev\/ui\/a11y/);
});

it("rejects masked or redirected package exports for measured components and styles", async (test) => {
  const fixture = copyFixture(test);
  const file = path.join(fixture, "packages/ui/package.json");
  const metadata = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const [name, target] of [
    ["./Button", null],
    ["./Button", { types: "./src/controls.tsx" }],
    ["./Button", { require: "./dist/esm/subpaths/Button.js" }],
    ["./Button", { browser: "./dist/esm/subpaths/Button.js" }],
    ["./a11y", { types: "./src/a11y.ts", browser: "./dist/esm/a11y.js" }],
    ["./css/Button.css", "./dist/css/Card.css"],
    ["./css/Button", { browser: "./dist/css/Card.css", default: "./dist/css/Button.css" }],
    ["./css/B*.css", "./dist/css/*.css"],
    ["./scss", null],
    ["./scss/components/button.scss", "./dist/scss/components/_card.scss"],
    ["./fonts/vui-glyphs.woff2", null],
    ["./REFERENCE.md", null],
    ["./asset-manifest.json", "./dist/manifest.json"]
  ] as const) {
    fs.writeFileSync(file, JSON.stringify({ ...metadata, exports: { ...metadata.exports, [name]: target } }));
    await assert.rejects(measureFixture(fixture), /Measurement entry point disagrees with package export/, name);
  }
});

it("rejects a measured file excluded from the npm package", async (test) => {
  const fixture = copyFixture(test);
  const file = path.join(fixture, "packages/ui/package.json");
  const metadata = JSON.parse(fs.readFileSync(file, "utf8"));
  metadata.files = ["src", "REFERENCE.md"];
  fs.writeFileSync(file, JSON.stringify(metadata));
  await assert.rejects(measureFixture(fixture), /Packed UI package is missing or changed: dist\//);
});

it("requires public TypeScript exports to point to packed files", async (test) => {
  const fixture = copyFixture(test);
  const file = path.join(fixture, "packages/ui/package.json");
  const metadata = JSON.parse(fs.readFileSync(file, "utf8"));
  metadata.exports["."].types = "./src/absent.ts";
  fs.writeFileSync(file, JSON.stringify(metadata));
  await assert.rejects(measureFixture(fixture), /Packed UI type export is missing: \. -> src\/absent\.ts/);
});

it("rejects empty stylesheets and unavailable stylesheet dependencies", async (test) => {
  const fixture = copyFixture(test);
  replaceArtifact(fixture, "css/Button.css", "");
  await assert.rejects(measureFixture(fixture), /Empty required stylesheet: css\/Button.css/);
  replaceArtifact(fixture, "css/Button.css", '@import "./Absent.css";');
  await assert.rejects(measureFixture(fixture), /Unexpected bundle dependency: ".\/Absent.css"/);
});

it("preserves measurements through helper file renames and local JSX aliases", async (test) => {
  const fixture = copyFixture(test);
  const sourceDir = path.join(fixture, "packages/ui/src");
  fs.renameSync(path.join(sourceDir, "a11y.ts"), path.join(sourceDir, "focus.ts"));
  for (const name of fs.readdirSync(sourceDir).filter((file) => /\.tsx?$/.test(file))) {
    const file = path.join(sourceDir, name);
    const text = fs.readFileSync(file, "utf8");
    const renamed = text.replaceAll("./a11y.ts", "./focus.ts");
    if (renamed !== text) fs.writeFileSync(file, renamed);
  }
  const packageFile = path.join(fixture, "packages/ui/package.json");
  const metadata = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  metadata.exports["./a11y"].types = "./src/focus.ts";
  metadata.files.push("NOTICE.txt");
  fs.writeFileSync(packageFile, JSON.stringify(metadata));
  const notice = "Additional package evidence.\n";
  fs.writeFileSync(path.join(fixture, "packages/ui/NOTICE.txt"), notice);

  const filter = path.join(sourceDir, "filter.tsx");
  const source = fs.readFileSync(filter, "utf8");
  const aliased = source.replace("{items.map((item, idx) => {", "{items.map((item, idx) => {\n          const Item = FacetItem;")
    .replace("<FacetItem\n", "<Item\n").replace("</FacetItem>", "</Item>");
  assert.match(aliased, /const Item = FacetItem;[\s\S]+<Item\b[\s\S]+<\/Item>/);
  fs.writeFileSync(filter, aliased);
  const evidence = await measureFixture(fixture);
  assert.ok(evidence.assets.some(({ id }) => id === "consumer:marginal:FacetList:css"));
  assert.equal(evidence.assets.find(({ id }) => id === "asset:package/NOTICE.txt")?.bytes, Buffer.byteLength(notice));
});

it("rejects symlinks in the build evidence before reading their target", async (test) => {
  const fixture = fs.mkdtempSync(path.join(ROOT, ".performance-fixture-"));
  test.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  fs.mkdirSync(path.join(fixture, "dist"));
  fs.symlinkSync("not-present.css", path.join(fixture, "dist/styles.css"));
  await assert.rejects(measureFixture(fixture), /Invalid performance input file type: dist\/styles.css/);
});

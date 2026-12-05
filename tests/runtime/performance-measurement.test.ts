import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { measurePerformance } from "../../scripts/measure-performance.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURE_REVISION = "a".repeat(40);

function measureFixture(root: string) {
  return measurePerformance(root, FIXTURE_REVISION, "rustc test-fixture", "cargo test-fixture");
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
  const marginal = records.get("consumer:marginal:Button:js");
  assert.equal(marginal?.consumerBaselineId, "consumer:table:js");
  assert.notEqual(marginal?.sha256, records.get("component:Button:js")?.sha256);
});

it("rejects a component omitted from the built inventory but still present in the source index", async (test) => {
  const fixture = fs.mkdtempSync(path.join(ROOT, ".performance-fixture-"));
  test.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  for (const file of ["dist", "packages/ui/dist", "packages/ui/package.json", "packages/ui/src/index.ts"]) {
    const dest = path.join(fixture, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(path.join(ROOT, file), dest, { recursive: true });
  }
  fs.appendFileSync(path.join(fixture, "packages/ui/src/index.ts"), '\nexport { FixturePrimitive } from "./layout.tsx";\n');
  await assert.rejects(measureFixture(fixture), /Built runtime exports disagree with the UI source index/);
});

it("rejects symlinks in the build evidence before reading their target", async (test) => {
  const fixture = fs.mkdtempSync(path.join(ROOT, ".performance-fixture-"));
  test.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  fs.mkdirSync(path.join(fixture, "dist"));
  fs.symlinkSync("not-present.css", path.join(fixture, "dist/styles.css"));
  await assert.rejects(measureFixture(fixture), /Invalid performance input file type: dist\/styles.css/);
});

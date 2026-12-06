import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprintBuild, identifySource, validateCompetitive } from "../packages/docs/src/benchmarks/report.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "packages", "docs", "dist");
const source = identifySource(root);
assert.ok(source.clean && source.revision, "Use a clean Git checkout to record a benchmark run.");

function execute(script, ...args) {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", script, ...args], { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Command failed: ${script}`);
}

const scratch = join(output, `.benchmark-${randomUUID()}.json`);
const path = join(output, "benchmarks-live.json");
const pending = join(output, `.benchmark-envelope-${randomUUID()}.json`);
mkdirSync(output, { recursive: true });
try {
  execute("scripts/build.ts");
  const build = fingerprintBuild(root);
  execute("bench/competitive/run-competitive.ts", "--report", scratch);
  assert.deepEqual(identifySource(root), source, "Benchmark inputs changed during the run.");
  assert.equal(fingerprintBuild(root), build, "Build assets changed during the run.");
  const report = validateCompetitive(JSON.parse(readFileSync(scratch, "utf8")));
  const result = JSON.stringify({ revision: source.revision, buildFingerprint: build, report }, null, 2) + "\n";
  writeFileSync(pending, result, { flag: "wx", mode: 0o600 });
  renameSync(pending, path);
  execute("scripts/build-docs.ts");
} finally {
  rmSync(scratch, { force: true });
  rmSync(pending, { force: true });
}
console.log(`Benchmark results recorded and rendered for ${source.revision}.`);

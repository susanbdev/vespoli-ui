import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpus, platform, arch } from "node:os";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { checkDocsOutput, checkedPath, writeOutput } from "../packages/docs/src/benchmarks/io.mjs";
import { fingerprintBuild, identifySource, validateCompetitive } from "../packages/docs/src/benchmarks/report.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = identifySource(root);
assert.ok(source.clean && source.revision, "Use an exact, clean Git checkout to record a benchmark run.");

checkDocsOutput(root);
for (const path of ["dist", "packages/ui/dist", "packages/lifecycle/dist", "packages/data/dist", "packages/contracts/dist"]) {
  checkedPath(root, path, "directory", true);
}

const started = performance.now();
const result = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/build.ts"], { cwd: root, stdio: "inherit" });
const buildTiming = {
  workload: "Canonical VUI artifact build with existing Cargo cache",
  elapsedMs: performance.now() - started, samples: 1,
  environment: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model ?? "Unknown" }
};
if (result.error) throw result.error;
assert.equal(result.status, 0, "Vespoli UI build failed.");

const buildFingerprint = fingerprintBuild(root);
const { runCompetitive } = await import("../bench/competitive/run-competitive.ts");
const report = validateCompetitive(await runCompetitive());
const version = (binary) => execFileSync(binary, ["--version"], { encoding: "utf8", cwd: root }).trim();
const { measurePerformance } = await import("./measure-performance.ts");
const consumer = await measurePerformance(root, source.revision, version("rustc"), version("cargo"));
export const liveRun = { revision: source.revision, buildFingerprint, report, consumer, buildTiming };
const { buildDocs } = await import("./build-docs.ts");
await buildDocs({ liveRun });
await buildDocs({ checkOnly: true, liveRun });
writeOutput(root, "packages/docs/dist/benchmarks-live.json", JSON.stringify(liveRun, null, 2) + "\n");
console.log(`Benchmark results recorded and rendered for ${source.revision}.`);

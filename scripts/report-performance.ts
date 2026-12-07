import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { comparePerformance, normalizeBuildLock } from "./compare-performance.ts";
import "./require-node.mjs";

const HARNESS_ROOT = path.resolve(import.meta.dirname, "..");
const BUILD_IMAGE = "docker.io/library/rust@sha256:544d4010f765adba2f996d292a7c7e17ba6e980e9e55752568d861fa292bd601";
const GENERATED_REFERENCE = "packages/ui/REFERENCE.md";
const NO_PROXY_ENV = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "FTP_PROXY", "NO_PROXY"]
  .flatMap((name) => ["--env", `${name}=`, "--env", `${name.toLowerCase()}=`]);

function git(repo: string, args: string[]): string {
  return execFileSync("git", ["--no-replace-objects", "-C", repo, ...args], { encoding: "utf8" });
}

function listSource(repo: string, revision: string): Array<{ file: string; digest: string }> {
  assert.match(revision, /^[0-9a-f]{40}$/, "Supply full, immutable Git commit identities");
  assert.equal(git(repo, ["rev-parse", "--verify", `${revision}^{commit}`]).trim(), revision);
  return git(repo, ["ls-tree", "-rz", revision]).split("\0").filter(Boolean).map((entry) => {
    const match = /^(?:100644|100755) blob ([0-9a-f]{40})\t(.+)$/s.exec(entry);
    assert.ok(match, "Performance builds require regular tracked files");
    return { file: match[2]!, digest: match[1]! };
  });
}

function verifySource(root: string, entries: ReturnType<typeof listSource>, building = false): void {
  for (const { file, digest } of entries) {
    if (building && file === GENERATED_REFERENCE) continue;
    const fullPath = path.join(root, file);
    const displayPath = JSON.stringify(file);
    assert.equal(fs.realpathSync(fullPath), fullPath, `Symlink in source snapshot: ${displayPath}`);
    assert.ok(fs.lstatSync(fullPath).isFile(), `Non-regular source file: ${displayPath}`);
    const data = fs.readFileSync(fullPath);
    const actual = createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
    assert.equal(actual, digest, `Source snapshot differs from commit: ${displayPath}`);
  }
}

function readBuildLock(root: string): unknown {
  return normalizeBuildLock(JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8")));
}

function buildRevision(repo: string, revision: string, nodeRoot: string, output: string, side: string): string {
  const entries = listSource(repo, revision);
  const archive = path.join(output, `${side}.tar`);
  const source = path.join(output, side);
  fs.mkdirSync(source);
  git(repo, ["archive", "--format=tar", "-o", archive, revision]);
  execFileSync("tar", ["-xf", archive, "-C", source]);
  fs.unlinkSync(archive);
  verifySource(source, entries);
  if (!isDeepStrictEqual(readBuildLock(source), readBuildLock(HARNESS_ROOT))) {
    throw new Error(`${side} dependency lock differs from the comparison harness; review comparable toolchain inputs first`);
  }
  fs.mkdirSync(path.join(source, "node_modules"));
  const log = path.join(output, `${side}-build.log`);
  const fd = fs.openSync(log, "wx");
  try {
    execFileSync("docker", [
      "run", "--rm", "--platform", "linux/amd64", "--network", "none", "--read-only",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      "--user", `${process.getuid!()}:${process.getgid!()}`, "--workdir", "/source",
      "--env", "HOME=/source", "--env", "CARGO_BUILD_JOBS=1",
      ...NO_PROXY_ENV,
      "--mount", `type=bind,src=${source},dst=/source`,
      "--mount", `type=bind,src=${path.join(HARNESS_ROOT, "node_modules")},dst=/source/node_modules,readonly`,
      "--mount", `type=bind,src=${nodeRoot},dst=/opt/vui-node,readonly`,
      BUILD_IMAGE, "sh", "-ec",
      'export PATH="/opt/vui-node/bin:$PATH"; node scripts/build.ts; node scripts/build-docs.ts'
    ], { stdio: ["ignore", fd, fd] });
  } catch {
    throw new Error(`${side} build failed for ${revision}. Build log: ${log}`);
  } finally {
    fs.closeSync(fd);
  }
  verifySource(source, entries, true);
  return source;
}

function collectRevision(source: string, revision: string, rustc: string, cargo: string, log: string): unknown {
  const fd = fs.openSync(log, "wx");
  try {
    const evidence = execFileSync(process.execPath, [
      path.join(HARNESS_ROOT, "scripts", "measure-performance.ts"), source, revision, rustc, cargo
    ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", fd] });
    return JSON.parse(evidence);
  } catch {
    throw new Error(`Missing or invalid measurement evidence for ${revision}. Measurement log: ${log}`);
  } finally {
    fs.closeSync(fd);
  }
}

function readLogExcerpt(log: string): string {
  const fd = fs.openSync(log, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const excerpt = Buffer.alloc(Math.min(size, 8192));
    const offset = size - excerpt.length;
    fs.readSync(fd, excerpt, 0, excerpt.length, offset);
    return (offset ? "[Earlier log output omitted]\n" : "") + excerpt.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function writeFailure(output: string, error: unknown): void {
  const summary = ["## VUI relative performance", "", "Comparison incomplete.", ""];
  const diagnostic = String(error).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ");
  summary.push(...diagnostic.split("\n").map((line) => `    ${line}`), "");
  for (const name of ["base-build", "base-measurement", "candidate-build", "candidate-measurement"]) {
    const log = path.join(output, `${name}.log`);
    if (!fs.existsSync(log)) continue;
    const excerpt = readLogExcerpt(log).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ");
    if (excerpt.trim()) summary.push(`### ${name}`, "", ...excerpt.split("\n").map((line) => `    ${line}`), "");
  }
  fs.writeFileSync(path.join(output, "summary.md"), summary.join("\n"));
}

const [repoArg, base, candidate, nodeArg, outputArg, harness, ...rest] = process.argv.slice(2);
assert.ok(repoArg && base && candidate && nodeArg && outputArg && harness && rest.length === 0,
  "Usage: node scripts/report-performance.ts REPOSITORY BASE_SHA CANDIDATE_SHA NODE_ROOT OUTPUT_DIR HARNESS_SHA");
const repo = fs.realpathSync(repoArg);
const nodeRoot = fs.realpathSync(nodeArg);
const output = path.resolve(outputArg);
assert.equal(fs.realpathSync(process.execPath), fs.realpathSync(path.join(nodeRoot, "bin", "node")),
  "Start the collector with NODE_ROOT/bin/node so it shares the exact revision build runtime");
verifySource(HARNESS_ROOT, listSource(repo, harness));
fs.mkdirSync(output);
assert.equal(fs.realpathSync(output), output, "Use an output path without symlinks");

let report: ReturnType<typeof comparePerformance>;
try {
  const [rustc, cargo] = execFileSync("docker", [
    "run", "--rm", "--platform", "linux/amd64", "--network", "none", "--read-only",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", BUILD_IMAGE,
    "sh", "-ec", "rustc --version; cargo --version"
  ], { encoding: "utf8" }).trim().split("\n");
  assert.ok(rustc?.startsWith("rustc 1.100.1 ") && cargo?.startsWith("cargo 1.100.1 "), "Unexpected Rust toolchain");

  const baseSource = buildRevision(repo, base, nodeRoot, output, "base");
  const baseEvidence = collectRevision(baseSource, base, rustc, cargo, path.join(output, "base-measurement.log"));
  fs.writeFileSync(path.join(output, "base.json"), JSON.stringify(baseEvidence, null, 2) + "\n");
  const candidateSource = buildRevision(repo, candidate, nodeRoot, output, "candidate");
  const candidateEvidence = collectRevision(candidateSource, candidate, rustc, cargo, path.join(output, "candidate-measurement.log"));
  fs.writeFileSync(path.join(output, "candidate.json"), JSON.stringify(candidateEvidence, null, 2) + "\n");
  report = comparePerformance(baseEvidence, candidateEvidence, { base, candidate });
} catch (error) {
  writeFailure(output, error);
  console.error(`Performance comparison incomplete. See ${path.join(output, "summary.md")}.`);
  process.exit(1);
}
fs.writeFileSync(path.join(output, "comparison.json"), JSON.stringify({ harness, buildImage: BUILD_IMAGE, ...report }, null, 2) + "\n");

const summary = [
  "## VUI relative performance",
  "",
  `- Base: \`${base}\``,
  `- Candidate: \`${candidate}\``,
  `- Measurement harness: \`${harness}\``,
  `- Build image: \`${BUILD_IMAGE}\``,
  `- Compared assets: ${report.assets.length}`,
  "",
  "The PR workflow publishes measurement telemetry. Independent review of this exact candidate is required for acceptance.",
  ""
];
if (harness !== base) {
  summary.push("The selected measurement harness is outside the PR base and requires independent verification.", "");
}
function formatDelta(value: number | undefined): string {
  if (value === undefined) return "";
  return value > 0 ? `+${value}` : String(value);
}

const unavailable: string[] = [];
for (const [side, workloads] of Object.entries(report.missingWorkloadComponents)) {
  for (const [workload, components] of Object.entries(workloads)) {
    if (components.length) unavailable.push(`- ${side} ${workload} workload is unavailable. Missing components: ${components.join(", ")}.`);
  }
}
if (unavailable.length) summary.push(...unavailable, "");

summary.push(
  "Sizes and deltas are bytes. Marginal costs use the corresponding consumer workload as the baseline.",
  `Assets flagged for review: ${report.assets.filter((asset) => asset.requiresReview).length}.`,
  "",
  "```json",
  JSON.stringify(report.configuration, null, 2),
  "```",
  "",
  "| Asset | Status | Raw base | Raw candidate | Raw delta | Raw % | Gzip base | Gzip candidate | Gzip delta | Gzip % | Marginal gzip base | Marginal gzip candidate | Review |",
  "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |"
);
for (const asset of report.assets) {
  const review = asset.requiresReview ? "Required" : asset.sharedSource ? `See ${asset.sharedSource}` : "";
  summary.push(`| ${asset.id} | ${asset.status} | ${asset.base?.bytes ?? ""} | ${asset.candidate?.bytes ?? ""} | ${formatDelta(asset.rawDelta?.bytes)} | ${asset.rawDelta?.percent?.toFixed(2) ?? ""} | ${asset.base?.gzipBytes ?? ""} | ${asset.candidate?.gzipBytes ?? ""} | ${formatDelta(asset.gzipDelta?.bytes)} | ${asset.gzipDelta?.percent?.toFixed(2) ?? ""} | ${asset.marginalGzipBytes?.base ?? ""} | ${asset.marginalGzipBytes?.candidate ?? ""} | ${review} |`);
}
summary.push("", "<details>", "<summary>Asset SHA-256 digests</summary>", "", "| Asset | Base | Candidate |", "| --- | --- | --- |");
for (const asset of report.assets) {
  summary.push(`| ${asset.id} | ${asset.base?.sha256 ?? ""} | ${asset.candidate?.sha256 ?? ""} |`);
}
summary.push("", "</details>", "");
fs.writeFileSync(path.join(output, "summary.md"), summary.join("\n"));
console.log(`Compared ${report.assets.length} assets. Evidence: ${output}`);

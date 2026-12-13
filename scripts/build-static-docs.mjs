import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { checkedPath, writeOutput } from "../packages/docs/src/benchmarks/io.mjs";
import { fingerprintBuild, identifySource, loadBenchmarks } from "../packages/docs/src/benchmarks/report.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = "packages/docs/dist";
const source = identifySource(root);
assert.ok(source.clean && source.revision, "Use an exact, clean Git checkout to build the static docs.");
const rust = execFileSync("rustc", ["--version"], { encoding: "utf8" }).trim();
assert.match(rust, /^rustc 1\.100\.1 /);
const { liveRun } = await import("./refresh-benchmarks.mjs");
assert.deepEqual(identifySource(root), source, "The source changed before static packaging.");

const { assembleSite } = await import("../packages/docs/src/site/assemble.mjs");
const { verifySite } = await import("./verify-docs-site.mjs");
const read = (path) => readFileSync(checkedPath(root, path, "file"));
const hash = (contents) => createHash("sha256").update(contents).digest("hex");
const evidence = loadBenchmarks(root, liveRun);

function packageSite() {
  const output = mkdtempSync(join(checkedPath(root, docs, "directory"), "pages-"));
  const write = (path, content) => writeOutput(output, path, content);
  try {
    write("index.html", [
      '<!doctype html><html lang="en"><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; base-uri 'none'">`,
      '<title>Vespoli UI</title><meta http-equiv="refresh" content="0; url=./docs/">',
      '<main><h1>Vespoli UI</h1><a href="./docs/">Documentation</a> ',
      '<a href="./docs/benchmarks/">Benchmarks</a></main></html>'
    ].join("\n"));
    assembleSite(root, (path, content) => write(`docs/${path}`, content));
    write("docs/benchmarks/evidence.json", JSON.stringify(evidence, null, 2) + "\n");
    const files = readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(output, join(entry.parentPath, entry.name))).sort();
    const entries = files.map((path) => {
      const contents = readFileSync(checkedPath(output, path, "file"));
      return { path, bytes: contents.length, sha256: hash(contents) };
    });
    const manifest = JSON.stringify({
      schemaVersion: 1,
      source: source.revision,
      toolchain: { node: process.version, rust },
      locks: Object.fromEntries(["Cargo.lock", "package-lock.json", "bench/competitive/package-lock.json"]
        .map((path) => [path, hash(read(path))])),
      vui: { fingerprint: fingerprintBuild(root), assetManifestSha256: hash(read("dist/asset-manifest.json")) },
      evidence: { path: "docs/benchmarks/evidence.json", revision: evidence.revision },
      files: entries
    }, null, 2) + "\n";
    write("provenance.json", manifest);
    return { output, digest: hash(manifest) };
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
}

const candidate = packageSite();
try {
  const repeat = packageSite();
  try {
    assert.equal(repeat.digest, candidate.digest, "Static assembly drifted with identical inputs.");
  } finally {
    rmSync(repeat.output, { recursive: true, force: true });
  }
  await verifySite(candidate.output);
  assert.deepEqual(identifySource(root), source);
} catch (error) {
  rmSync(candidate.output, { recursive: true, force: true });
  throw error;
}

console.log(`Site provenance SHA-256: ${candidate.digest}`);
console.log(`Static docs and benchmarks built at ${relative(root, candidate.output)}/docs/.`);

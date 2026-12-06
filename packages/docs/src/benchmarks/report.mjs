import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const inputPaths = [
  "Cargo.toml", "Cargo.lock", "crates", "package.json", "package-lock.json",
  "packages/ui", "packages/styled", "packages/styled-compiler", "scripts", "bench"
];

export const snapshotRevision = "621deeff1f827636ccae0a2be6a75c0ae4a78bd8";
export const evidenceUrl = "https://github.com/susanbdev/dotagent-recovery/tree/chore/vui/evidence";
const evidenceHashes = {
  "competitive.json": "13985dcb8b3fc982f29528bfda5f808e8c52a5722392c6582d9ea3f53bd999ec",
  "browser.json": "460213550312a6741794c2a4745c475887de96a7216c3d68cb442030ca6c9830",
  "edge.json": "5d7469133a983276fb42c62984d7c59df8327abbfc078b1df13bc9cf188c52ae",
  "agent-dx.json": "707c7bf39690439f5bd926c4a793daf6268989f410405a730f6c3267e7fd387a",
  "frameworks.json": "0e7a35843929693a97d5da08c4e9410b4782f9c27e1a95317fd06d6ab568e142"
};

export function identifySource(directory) {
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }
  }).trim();
  try {
    const top = git("rev-parse", "--show-toplevel");
    if (top !== realpathSync(directory)) return { revision: null, clean: false };
    const revision = git("rev-parse", "--verify", "HEAD");
    const clean = git("status", "--porcelain=v1", "--untracked-files=normal", "--", ...inputPaths) === "";
    return { revision, clean };
  } catch {
    return { revision: null, clean: false };
  }
}

export function measureBuild(directory) {
  return [
    ["Aggregate stylesheet", "dist/styles.css"],
    ["API reference", "packages/ui/REFERENCE.md"],
    ["Glyph subset", "dist/fonts/vui-glyphs.woff2"]
  ].map(([label, path]) => {
    const data = readFileSync(join(directory, path));
    return {
      label, path, raw: data.byteLength, gzip: gzipSync(data, { level: 9 }).byteLength,
      brotli: brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).byteLength,
      sha256: digest(data)
    };
  });
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function fingerprintBuild(directory) {
  // The compiled manifest must be present for a run to replace the historical snapshot.
  const manifest = readFileSync(join(directory, "dist", "asset-manifest.json"));
  return digest(JSON.stringify([digest(manifest), ...measureBuild(directory).map((value) => value.sha256)]));
}

export function validateCompetitive(report) {
  assert.ok(report?.schemaVersion === 1 && Array.isArray(report.competitors));
  assert.ok(typeof report.environment?.nodeVersion === "string" && Number.isFinite(Date.parse(report.timestamp)));
  assert.ok(report.methodology?.reactExternalized === true);
  const ids = new Set();
  for (const row of report.competitors) {
    assert.ok(typeof row.id === "string" && !ids.has(row.id));
    assert.ok(typeof row.label === "string" && typeof row.version === "string");
    ids.add(row.id);
    for (const fixture of [row.singleButton, row.multiSurface]) {
      for (const key of ["jsGzipBytes", "cssGzipBytes", "totalGzipBytes", "jsBrotliBytes", "cssBrotliBytes", "runtimeStyleEngineGzipBytes"]) {
        assert.ok(Number.isSafeInteger(fixture?.[key]) && fixture[key] >= 0, `${row.id}: ${key}`);
      }
      assert.equal(fixture.totalGzipBytes, fixture.jsGzipBytes + fixture.cssGzipBytes);
    }
    for (const timing of [row.ssrRender200Rows, row.domMount100Rows, row.domSingleRowUpdate].filter(Boolean)) {
      assert.ok(Number.isFinite(timing.medianMs) && timing.medianMs >= 0);
      assert.ok(Number.isFinite(timing.p95Ms) && timing.p95Ms >= timing.medianMs);
    }
  }
  assert.ok(ids.has("vespoli-ui") && ids.has("raw-html-css"), "Missing required benchmark baselines");
  return report;
}

function readSeed(name) {
  const bytes = readFileSync(new URL(`./evidence/${name}`, import.meta.url));
  if (Object.hasOwn(evidenceHashes, name)) assert.equal(digest(bytes), evidenceHashes[name], `Evidence digest: ${name}`);
  return JSON.parse(bytes);
}

function readLive(directory, docsOutput, source) {
  if (!source.clean || !source.revision) return null;
  let text;
  try {
    text = readFileSync(join(docsOutput, "benchmarks-live.json"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }

  const envelope = JSON.parse(text);
  if (envelope.revision !== source.revision || envelope.buildFingerprint !== fingerprintBuild(directory)) return null;
  return validateCompetitive(envelope.report);
}

export function loadBenchmarks(directory, docsOutput) {
  const checkout = identifySource(directory);
  const reference = validateCompetitive(readSeed("competitive.json"));
  const current = readLive(directory, docsOutput, checkout);
  return {
    checkout, build: measureBuild(directory), competitive: current ?? reference, fresh: current !== null,
    revision: current ? checkout.revision : snapshotRevision,
    framework: readSeed("frameworks.json"), relative: readSeed("pr-7.json"),
    browser: readSeed("browser.json"), edge: readSeed("edge.json"), agentDx: readSeed("agent-dx.json")
  };
}

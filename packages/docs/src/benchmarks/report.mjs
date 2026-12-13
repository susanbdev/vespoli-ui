import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import esbuild from "esbuild";
import { checkedPath } from "./io.mjs";

export const snapshotRevision = "621deeff1f827636ccae0a2be6a75c0ae4a78bd8";
export const evidenceUrl = "https://github.com/susanbdev/vespoli-ui/tree/main/packages/docs/src/benchmarks/evidence";
export const relativeEvidenceUrl = "https://github.com/susanbdev/vespoli-ui/pull/7";
const evidenceHashes = {
  "qualification.json": "d2465137e241a92b7e12f9e5766a7f9302ba3c3c7e866898f546d57df589c47d",
  "competitive.json": "13985dcb8b3fc982f29528bfda5f808e8c52a5722392c6582d9ea3f53bd999ec",
  "browser.json": "460213550312a6741794c2a4745c475887de96a7216c3d68cb442030ca6c9830",
  "edge.json": "5d7469133a983276fb42c62984d7c59df8327abbfc078b1df13bc9cf188c52ae",
  "agent-dx.json": "707c7bf39690439f5bd926c4a793daf6268989f410405a730f6c3267e7fd387a",
  "frameworks.json": "0e7a35843929693a97d5da08c4e9410b4782f9c27e1a95317fd06d6ab568e142",
  "pr-7.json": "e2664dbdef80207254221d1d963486e8a866cda8f8cda4acfcdcfc9d2a6704bf"
};

const exactRevision = /^[0-9a-f]{40}$/;
const generatedPaths = [
  "/dist/", "/packages/*/dist/", "/target/", "/node_modules/", "/bench/competitive/node_modules/",
  "/tests/browser/quality/node_modules/"
];

export function identifySource(directory) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0"
  });
  const runGit = (...args) => execFileSync("git", ["-C", directory, "-c", "core.fsmonitor=false", ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env
  });
  let revision = null;
  try {
    if (runGit("rev-parse", "--show-toplevel").trim() !== realpathSync(directory)) return { revision, clean: false };
    const head = runGit("rev-parse", "--verify", "HEAD").trim();
    if (!exactRevision.test(head)) return { revision, clean: false };
    revision = head;
    runGit("diff-index", "--cached", "--quiet", revision, "--");
    const generated = generatedPaths.map((pattern) => `--exclude=${pattern}`);
    if (runGit("ls-files", "--others", "-z", ...generated)) return { revision, clean: false };

    // Read the committed bytes directly, including files marked assume-unchanged.
    const records = runGit("ls-tree", "-rz", revision).split("\0").filter(Boolean);
    const clean = records.every((record) => {
      const entry = /^100(?:644|755) blob ([0-9a-f]{40})\t(.+)$/s.exec(record);
      if (!entry) return false;
      const bytes = readFileSync(checkedPath(directory, entry[2], "file"));
      const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
      return blob === entry[1];
    });
    return { revision, clean: records.length > 0 && clean };
  } catch {
    return { revision, clean: false };
  }
}

export function measureBuild(directory) {
  return [
    ["Aggregate stylesheet", "dist/styles.css"],
    ["API reference", "packages/ui/REFERENCE.md"],
    ["Glyph subset", "dist/fonts/vui-glyphs.woff2"]
  ].map(([label, path]) => {
    const data = readFileSync(checkedPath(directory, path, "file"));
    return {
      label, path, raw: data.byteLength, gzip: gzipSync(data, { level: 9 }).byteLength,
      brotli: brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).byteLength,
      sha256: computeDigest(data)
    };
  });
}

function measureStateBundles(directory) {
  const measureBundleEntry = (relPath) => {
    const abs = checkedPath(directory, relPath, "file");
    const built = esbuild.buildSync({
      entryPoints: [abs],
      bundle: true,
      minify: true,
      format: "esm",
      target: ["es2022"],
      external: ["react"],
      write: false
    });
    const bytes = built.outputFiles[0].contents;
    return {
      rawBytes: bytes.byteLength,
      gzipBytes: gzipSync(bytes, { level: 9 }).byteLength
    };
  };
  return {
    core: measureBundleEntry("packages/state/src/index.ts"),
    records: measureBundleEntry("packages/state/src/records.ts")
  };
}

function measureSelectAsset(directory) {
  const manifest = JSON.parse(readFileSync(checkedPath(directory, "dist/asset-manifest.json", "file"), "utf8"));
  const byPath = new Map(manifest.assets.map((entry) => [entry.path, entry]));
  const css = byPath.get("css/Select.css");
  const js = byPath.get("esm/controls/Select.js");
  assert.ok(css && js, "Select standalone CSS and JS assets must exist in dist/asset-manifest.json.");
  return {
    cssGzipBytes: css.gzipBytes,
    jsGzipBytes: js.gzipBytes,
    totalGzipBytes: css.gzipBytes + js.gzipBytes
  };
}

function readSiteMeta(directory) {
  const pkg = JSON.parse(readFileSync(checkedPath(directory, "package.json", "file"), "utf8"));
  const manifest = JSON.parse(readFileSync(checkedPath(directory, "dist/manifest.json", "file"), "utf8"));
  return {
    versionLabel: `v${pkg.version || "1.0.0"}`,
    componentCount: Array.isArray(manifest.components) ? manifest.components.length : 104
  };
}

function computeDigest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function fingerprintBuild(directory) {
  const manifest = readFileSync(checkedPath(directory, "dist/asset-manifest.json", "file"));
  const { assets, totalAssets } = JSON.parse(manifest);
  assert.ok(Array.isArray(assets) && assets.length === totalAssets && assets.length > 0);
  for (const { path, sha256 } of assets) {
    for (const output of ["dist", "packages/ui/dist"]) {
      const bytes = readFileSync(checkedPath(directory, `${output}/${path}`, "file"));
      assert.equal(computeDigest(bytes), sha256, `Asset digest: ${output}/${path}`);
    }
  }
  return computeDigest(JSON.stringify([computeDigest(manifest), ...measureBuild(directory).map((asset) => asset.sha256)]));
}

const isValidText = (value, limit) =>
  typeof value === "string" && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
const isValidCount = (value) => Number.isSafeInteger(value) && value >= 0;
const sizeKeys = [
  "jsMinBytes", "jsGzipBytes", "jsBrotliBytes", "cssMinBytes", "cssGzipBytes", "cssBrotliBytes",
  "totalGzipBytes", "runtimeStyleEngineGzipBytes"
];
const timingKeys = ["ssrRender200Rows", "domMount100Rows", "domSingleRowUpdate"];

export function validateCompetitive(report, reference = readSeed("competitive.json")) {
  assert.ok(report?.schemaVersion === 1 && Array.isArray(report.competitors));
  assert.ok(isValidText(report.timestamp, 24) && Number.isFinite(Date.parse(report.timestamp)));
  assert.equal(new Date(report.timestamp).toISOString(), report.timestamp);
  for (const key of ["nodeVersion", "reactVersion", "bundler", "cpuModel"]) {
    assert.ok(isValidText(report.environment?.[key], 128), `Invalid benchmark environment: ${key}`);
  }
  assert.equal(report.methodology?.reactExternalized, true);
  assert.equal(report.competitors.length, reference.competitors.length);

  for (const [index, row] of report.competitors.entries()) {
    const expected = reference.competitors[index];
    for (const key of ["id", "category", "workloadParity", "cssScope"]) assert.equal(row?.[key], expected[key]);
    assert.ok(isValidText(row.version, 32) && isValidText(row.workloadDisclosure, 512), `Invalid benchmark labels: ${row.id}`);
    for (const fixture of [row.singleButton, row.multiSurface]) {
      for (const key of sizeKeys) assert.ok(isValidCount(fixture?.[key]), `${row.id}: ${key}`);
      assert.equal(fixture.totalGzipBytes, fixture.jsGzipBytes + fixture.cssGzipBytes);
      assert.ok(isValidCount(fixture.jsBrotliBytes + fixture.cssBrotliBytes));
    }
    assert.equal(Object.hasOwn(row, "fullAggregateCssGzipBytes"), Object.hasOwn(expected, "fullAggregateCssGzipBytes"));
    if (Object.hasOwn(expected, "fullAggregateCssGzipBytes")) assert.ok(isValidCount(row.fullAggregateCssGzipBytes));
    for (const key of timingKeys) {
      assert.equal(Object.hasOwn(row, key), Object.hasOwn(expected, key), `${row.id}: ${key}`);
      if (!Object.hasOwn(expected, key)) continue;
      const timing = row[key];
      for (const field of ["medianMs", "p95Ms", "meanMs", "stddevMs"]) {
        assert.ok(Number.isFinite(timing?.[field]) && timing[field] >= 0, `${row.id}: ${key}.${field}`);
      }
      assert.ok(timing.p95Ms >= timing.medianMs);
      if (key.startsWith("dom")) assert.equal(timing.syntheticDomHarness, true);
    }
  }
  if (report !== reference) {
    assert.ok(isValidText(report.chromium, 64));
    assert.deepEqual(report.browserTrials?.map(row => row.id), ["vespoli-ui", "raw-html-css", "mui", "antd"]);
    for (const row of report.browserTrials) {
      assert.equal(row.samples, 20);
      for (const key of ["paint", "hydration", "update"]) {
        const values = row.raw[key];
        assert.equal(values.length, row.samples);
        assert.ok(values.every(value => Number.isFinite(value) && value >= 0));
        const sorted = [...values].sort((a, b) => a - b);
        assert.equal(row[key].medianMs, Number(((sorted[9] + sorted[10]) / 2).toFixed(3)));
        assert.equal(row[key].p95Ms, Number(sorted[18].toFixed(3)));
      }
    }
  }
  return report;
}

function readSeed(name) {
  assert.ok(Object.hasOwn(evidenceHashes, name), `Missing evidence digest: ${name}`);
  const directory = fileURLToPath(new URL("./", import.meta.url));
  const bytes = readFileSync(checkedPath(directory, `evidence/${name}`, "file"));
  assert.equal(computeDigest(bytes), evidenceHashes[name], `Evidence digest: ${name}`);
  return JSON.parse(bytes);
}

export function loadBenchmarks(directory, liveRun) {
  const checkout = identifySource(directory);
  const reference = readSeed("competitive.json");
  if (liveRun !== undefined) {
    assert.ok(checkout.clean && checkout.revision === liveRun.revision, "Benchmark revision changed.");
    assert.equal(fingerprintBuild(directory), liveRun.buildFingerprint, "Benchmark build changed.");
  }
  const qualification = readSeed("qualification.json");
  assert.equal(qualification.revision, "ccdc7c592621d20f812fbc738245da76f8da9073");
  validateCompetitive(qualification.report, reference);
  const fresh = liveRun !== undefined;
  return {
    qualification, checkout, build: measureBuild(directory), fresh, consumer: liveRun?.consumer, buildTiming: liveRun?.buildTiming,
    stateBundles: measureStateBundles(directory),
    selectAsset: measureSelectAsset(directory),
    siteMeta: readSiteMeta(directory),
    competitive: validateCompetitive(fresh ? liveRun.report : reference, reference),
    revision: fresh ? checkout.revision : snapshotRevision,
    framework: readSeed("frameworks.json"), relative: readSeed("pr-7.json"),
    browser: readSeed("browser.json"), edge: readSeed("edge.json"), agentDx: readSeed("agent-dx.json")
  };
}

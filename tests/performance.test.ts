import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  comparePerformance,
  PERFORMANCE_BUNDLER,
  PERFORMANCE_COMPRESSION
} from "../scripts/compare-performance.ts";
import type {
  AssetMeasurement,
  MeasurementConfiguration,
  PerformanceMeasurement
} from "../scripts/compare-performance.ts";

const REVISIONS = { base: "a".repeat(40), candidate: "b".repeat(40) };
const CONFIGURATION: MeasurementConfiguration = {
  compression: PERFORMANCE_COMPRESSION,
  bundler: PERFORMANCE_BUNDLER,
  toolchain: {
    node: "24.0.0",
    zlib: "1.3.1",
    esbuild: "0.28.2",
    rustc: "1.100.1",
    cargo: "1.100.1",
    sass: "1.108.2",
    typescript: "5.9.3"
  }
};
const REFERENCE = "reference:packages/ui/REFERENCE.md";
const DOCS = "reference:packages/docs/dist/reference";
const DOC = `${DOCS}/INDEX.md`;

function createAsset(
  id: string,
  kind: AssetMeasurement["kind"],
  gzipBytes: number,
  salt = ""
): AssetMeasurement {
  const bytes = gzipBytes * 2;
  const sha256 = createHash("sha256").update(`${id}:${bytes}:${gzipBytes}:${salt}`).digest("hex");
  if (id.startsWith("consumer:marginal:")) {
    const [, , component, format] = id.split(":");
    const workload = component === "Button" ? "table" : "button";
    return { id, kind, bytes, gzipBytes, sha256, consumerBaselineId: `consumer:${workload}:${format}` };
  }
  return { id, kind, bytes, gzipBytes, sha256 };
}

function createMeasurement(
  revision: string,
  components: readonly string[] = ["Button", "Card"]
): PerformanceMeasurement {
  const assets = [
    createAsset("aggregate:css", "aggregate", 10_000),
    createAsset("aggregate:js", "aggregate", 10_000),
    createAsset(REFERENCE, "reference", 10_000),
    createAsset("asset:css/motion.css", "shared", 1_000),
    createAsset("asset:css/tokens.css", "shared", 2_600),
    createAsset("asset:css/utilities.css", "shared", 1_000),
    createAsset("consumer:button:css", "consumer", 300),
    createAsset("consumer:button:js", "consumer", 300),
    createAsset("consumer:table:css", "consumer", 400),
    createAsset("consumer:table:js", "consumer", 400)
  ];
  for (const file of ["INDEX.md", "lifecycle.md", "contracts.md", "data.md", "tokens.md"]) {
    assets.push(createAsset(`${DOCS}/${file}`, "reference", 5_000));
  }
  for (const file of [
    "asset-manifest.json", "css/reset.css", "css/typography.css", "css/grid.css", "css/theme.css",
    "esm/index.js", "esm/a11y.js", "esm/transitions.js", "fonts/vui-glyphs.woff2"
  ]) {
    assets.push(createAsset(`asset:${file}`, "shared", 500));
  }
  for (const component of components) {
    assets.push(createAsset(`${DOCS}/components/${component}.md`, "reference", 100));
    assets.push(createAsset(`component:${component}:asset:esm/subpaths/${component}.js`, "component", 100));
    for (const format of ["css", "js"]) {
      assets.push(createAsset(`component:${component}:${format}`, "component", 500));
      assets.push(createAsset(`consumer:marginal:${component}:${format}`, "consumer", 550));
    }
  }
  return { revision, configuration: CONFIGURATION, components, assets };
}

function resizeAsset(
  measurement: PerformanceMeasurement,
  id: string,
  gzipBytes: number,
  salt?: string
): PerformanceMeasurement {
  const existing = measurement.assets.find((asset) => asset.id === id);
  assert.ok(existing, id);
  return {
    ...measurement,
    assets: measurement.assets.map((asset) => asset === existing
      ? createAsset(id, existing.kind, gzipBytes, salt)
      : asset)
  };
}

describe("relative performance measurements", () => {
  const base = createMeasurement(REVISIONS.base);
  const candidate = createMeasurement(REVISIONS.candidate);

  it("reports unchanged assets and sorts measurements independently of input order", () => {
    const report = comparePerformance(base, candidate, REVISIONS);
    assert.ok(report.assets.every(({ status, rawDelta, gzipDelta, requiresReview }) =>
      status === "unchanged" && rawDelta.bytes === 0 && rawDelta.percent === 0 &&
      gzipDelta.bytes === 0 && gzipDelta.percent === 0 && !requiresReview));
    const ids = report.assets.map(({ id }) => id);
    assert.deepEqual(ids, [...ids].sort());
    assert.deepEqual(report.revisions, REVISIONS);
    assert.deepEqual(report.configuration, CONFIGURATION);

    const reverse = (evidence: PerformanceMeasurement) => ({
      ...evidence,
      assets: [...evidence.assets].reverse(),
      components: [...evidence.components].reverse(),
      configuration: {
        ...evidence.configuration,
        toolchain: Object.fromEntries(Object.entries(evidence.configuration.toolchain).reverse()),
        bundler: Object.fromEntries(Object.entries(evidence.configuration.bundler).reverse())
      }
    });
    assert.equal(JSON.stringify(comparePerformance(reverse(base), reverse(candidate), REVISIONS)), JSON.stringify(report));
  });

  it("reports component additions and removals without inventing prior sizes or flagging new footprints", () => {
    const expanded = createMeasurement(REVISIONS.candidate, ["Button", "Dialog"]);
    const report = comparePerformance(base, expanded, REVISIONS);
    const assets = new Map(report.assets.map((asset) => [asset.id, asset]));

    for (const format of ["css", "js"]) {
      const removed = assets.get(`component:Card:${format}`);
      const added = assets.get(`component:Dialog:${format}`);
      assert.ok(removed && added);
      assert.equal(removed.status, "removal");
      assert.equal(removed.candidate, null);
      assert.deepEqual(removed.rawDelta, { bytes: -1_000, percent: -100 });
      assert.deepEqual(removed.gzipDelta, { bytes: -500, percent: -100 });
      assert.equal(added.status, "addition");
      assert.equal(added.base, null);
      assert.deepEqual(added.gzipDelta, { bytes: 500, percent: null });
      assert.equal(added.requiresReview, false);
      assert.deepEqual(assets.get(`consumer:marginal:Dialog:${format}`)?.marginalGzipBytes, {
        base: null, candidate: 250
      });
      assert.deepEqual(assets.get(`consumer:marginal:Card:${format}`)?.marginalGzipBytes, {
        base: 250, candidate: null
      });
    }
  });

  it("keeps standalone bundle size distinct from marginal consumer cost", () => {
    const lean = resizeAsset(candidate, "consumer:marginal:Card:js", 275);
    const report = comparePerformance(base, lean, REVISIONS);
    const standalone = report.assets.find(({ id }) => id === "component:Card:js");
    const consumer = report.assets.find(({ id }) => id === "consumer:marginal:Card:js");
    assert.ok(standalone && consumer);
    assert.equal(standalone.candidate?.gzipBytes, 500);
    assert.equal(consumer.candidate?.gzipBytes, 275);
    assert.deepEqual(consumer.marginalGzipBytes, { base: 250, candidate: -25 });
  });

  it("reports signed deltas and catches component growth despite aggregate savings", () => {
    const smaller = resizeAsset(candidate, "aggregate:css", 9_000);
    const larger = resizeAsset(smaller, "component:Card:css", 600);
    const shorter = resizeAsset(larger, "component:Button:js", 450);
    const sameSize = resizeAsset(shorter, "component:Button:css", 500, "different-content");
    const assets = new Map(comparePerformance(base, sameSize, REVISIONS).assets.map((asset) => [asset.id, asset]));
    assert.deepEqual(assets.get("component:Card:css")?.gzipDelta, { bytes: 100, percent: 20 });
    assert.deepEqual(assets.get("aggregate:css")?.rawDelta, { bytes: -2_000, percent: -10 });
    assert.deepEqual(assets.get("component:Button:js")?.gzipDelta, { bytes: -50, percent: -10 });
    assert.equal(assets.get("component:Card:css")?.requiresReview, true);
    assert.equal(assets.get("component:Button:js")?.requiresReview, false);
    assert.equal(assets.get("component:Button:css")?.status, "modification");
    assert.deepEqual(assets.get("component:Button:css")?.gzipDelta, { bytes: 0, percent: 0 });
  });

  it("requires both strict thresholds for existing component and shared foundation growth", () => {
    const adjustedBase = resizeAsset(base, "component:Button:js", 1_000);
    const changes = [
      ["component:Button:css", 564],
      ["component:Button:js", 1_100],
      ["component:Card:css", 565],
      ["asset:css/tokens.css", 2_730],
      ["asset:css/utilities.css", 1_128],
      ["asset:css/motion.css", 1_129]
    ] as const;
    const changed = changes.reduce((result, [id, size]) => resizeAsset(result, id, size), candidate);
    const report = comparePerformance(adjustedBase, changed, REVISIONS);
    assert.deepEqual(report.assets.filter(({ requiresReview }) => requiresReview).map(({ id }) => id), [
      "asset:css/motion.css",
      "component:Card:css"
    ]);
  });

  it("attributes generated partials and manifests to their owning component", () => {
    const scss = "component:Card:asset:scss/components/_card.scss";
    const metadata = "component:Card:asset:manifests/Card.json";
    const previous = {
      ...base,
      assets: [...base.assets, createAsset(scss, "component", 100), createAsset(metadata, "component", 100)]
    };
    const next = {
      ...candidate,
      assets: [...candidate.assets, createAsset(scss, "component", 165), createAsset(metadata, "component", 165)]
    };
    const rows = comparePerformance(previous, next, REVISIONS).assets;
    assert.deepEqual(rows.filter(({ requiresReview }) => requiresReview).map(({ id }) => id), [metadata, scss]);

    const mislabeled = {
      ...next,
      assets: [...next.assets, createAsset("component:Card:asset:manifests/Button.json", "component", 200)]
    };
    assert.throws(() => comparePerformance(previous, mislabeled, REVISIONS), /asset identity or classification/);
  });

  it("does not flag aggregate and documentation growth as a review threshold violation", () => {
    const changed = ["aggregate:css", "aggregate:js", REFERENCE, DOC].reduce(
      (result, id) => resizeAsset(result, id, 100_000), candidate
    );
    const report = comparePerformance(base, changed, REVISIONS);
    assert.equal(report.assets.filter(({ requiresReview }) => requiresReview).length, 0);
    assert.equal(report.assets.filter(({ status }) => status === "modification").length, 4);
  });

  it("distinguishes a measured zero from absent evidence", () => {
    const empty = resizeAsset(base, "component:Button:css", 0);
    const grown = resizeAsset(candidate, "component:Button:css", 65);
    const asset = comparePerformance(empty, grown, REVISIONS).assets.find(({ id }) => id === "component:Button:css");
    assert.ok(asset);
    assert.equal(asset.base?.gzipBytes, 0);
    assert.equal(asset.status, "modification");
    assert.deepEqual(asset.gzipDelta, { bytes: 65, percent: null });
    assert.equal(asset.requiresReview, true);
  });

  it("reports renamed physical modules as paired removals and additions", () => {
    const paths = new Map([
      ["asset:esm/a11y.js", "asset:esm/accessibility.js"],
      ["asset:esm/transitions.js", "asset:esm/motion.js"]
    ]);
    const renamed = {
      ...candidate,
      assets: candidate.assets.map((asset) => ({ ...asset, id: paths.get(asset.id) ?? asset.id }))
    };
    const rows = new Map(comparePerformance(base, renamed, REVISIONS).assets.map((row) => [row.id, row]));
    for (const [oldId, newId] of paths) {
      const removed = rows.get(oldId);
      const added = rows.get(newId);
      assert.ok(removed && added);
      assert.equal(removed.status, "removal");
      assert.equal(removed.candidate, null);
      assert.deepEqual(removed.gzipDelta, { bytes: -500, percent: -100 });
      assert.equal(added.status, "addition");
      assert.equal(added.base, null);
      assert.deepEqual(added.gzipDelta, { bytes: 500, percent: null });
    }
  });

  it("keeps percentage undefined when removing an observed zero-sized asset", () => {
    const zero = resizeAsset(base, "asset:css/theme.css", 0);
    const absent = { ...candidate, assets: candidate.assets.filter(({ id }) => id !== "asset:css/theme.css") };
    const row = comparePerformance(zero, absent, REVISIONS).assets.find(({ id }) => id === "asset:css/theme.css");
    assert.ok(row);
    assert.equal(row.status, "removal");
    assert.deepEqual(row.gzipDelta, { bytes: 0, percent: null });
  });

  it("rejects missing, incomplete, and wrongly attributed comparison evidence", () => {
    assert.throws(() => comparePerformance(undefined, candidate, REVISIONS), /Missing base measurement evidence/);
    assert.throws(() => comparePerformance(candidate, candidate, REVISIONS), /does not match revision/);
    assert.throws(() => comparePerformance(base, candidate, { ...REVISIONS, base: "main" }), /full Git revisions/);
    for (const id of [
      "aggregate:js", "asset:asset-manifest.json", "component:Card:js", "consumer:marginal:Card:css",
      "component:Card:asset:esm/subpaths/Card.js", "asset:css/tokens.css", DOC, `${DOCS}/components/Card.md`
    ]) {
      const incomplete = { ...base, assets: base.assets.filter((asset) => asset.id !== id) };
      assert.throws(() => comparePerformance(incomplete, candidate, REVISIONS), /Missing base asset measurement/);
    }
    const hidden = { ...candidate, components: ["Button"] };
    assert.throws(() => comparePerformance(base, hidden, REVISIONS), /Invalid candidate asset identity/);
  });

  it("rejects invalid sizes, hashes, classifications, and duplicate identities", () => {
    const [asset, ...others] = candidate.assets;
    assert.ok(asset);
    const invalid = [{ bytes: -1 }, { gzipBytes: Infinity }, { gzipBytes: 1.5 }, { gzipBytes: "25" }, { sha256: "bad" }];
    for (const fields of invalid) {
      const malformed = { ...candidate, assets: [{ ...asset, ...fields }, ...others] };
      assert.throws(() => comparePerformance(base, malformed, REVISIONS), /Invalid candidate asset measurement/);
    }
    const contradictory = { ...candidate, assets: [{ ...asset, bytes: asset.bytes + 1 }, ...others] };
    assert.throws(() => comparePerformance(base, contradictory, REVISIONS), /Inconsistent sizes for identical content/);
    const wrongKind = { ...candidate, assets: [{ ...asset, kind: "shared" }, ...others] };
    assert.throws(() => comparePerformance(base, wrongKind, REVISIONS), /asset identity or classification/);
    const duplicate = { ...candidate, assets: [asset, ...candidate.assets] };
    assert.throws(() => comparePerformance(base, duplicate, REVISIONS), /Duplicate candidate asset identity/);
    const duplicateComponent = { ...candidate, components: ["Button", "Button", "Card"] };
    assert.throws(() => comparePerformance(base, duplicateComponent, REVISIONS), /duplicate candidate component identity/);
  });

  it("requires identical approved compression and bundling settings and toolchain versions", () => {
    const byCompression = (measurement: PerformanceMeasurement) => ({
      ...measurement, configuration: { ...CONFIGURATION, compression: { algorithm: "gzip", level: 1 } }
    });
    assert.throws(() => comparePerformance(base, byCompression(candidate), REVISIONS), /Invalid candidate compression/);
    assert.throws(() => comparePerformance(byCompression(base), byCompression(candidate), REVISIONS), /Invalid base compression/);
    const alteredExternals = {
      ...candidate,
      configuration: { ...CONFIGURATION, bundler: { ...PERFORMANCE_BUNDLER, external: ["react"] } }
    };
    assert.throws(() => comparePerformance(base, alteredExternals, REVISIONS), /Invalid candidate bundler/);
    const otherToolchain = {
      ...candidate, configuration: { ...CONFIGURATION, toolchain: { ...CONFIGURATION.toolchain, zlib: "1.3.2" } }
    };
    assert.throws(() => comparePerformance(base, otherToolchain, REVISIONS), /toolchains differ/);
    const missingToolchain = { ...candidate, configuration: { ...CONFIGURATION, toolchain: {} } };
    assert.throws(() => comparePerformance(base, missingToolchain, REVISIONS), /Missing candidate toolchain identity/);
  });
});

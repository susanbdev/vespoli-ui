import { isDeepStrictEqual } from "node:util";
import { toKebab } from "../packages/styled-compiler/src/ast-pass.ts";
import { GRID_COMPONENTS } from "../packages/styled-compiler/src/style-retention.ts";

export const PERFORMANCE_COMPRESSION = { algorithm: "gzip", level: 9 } as const;
export const PERFORMANCE_BUNDLER = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  treeShaking: true,
  jsx: "automatic",
  nodeEnv: "production",
  external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom/client", "react-dom/server"],
  resolver: "verified-dist-files",
  fontLoader: "file",
  sideEffects: "css-and-scss-only"
} as const;

export const PERFORMANCE_WORKLOADS = {
  button: ["Button"],
  table: ["Table", "TableBody", "TableRow", "TableCell"]
} as const;

export type ConsumerWorkload = keyof typeof PERFORMANCE_WORKLOADS;

export function findMissingWorkloadComponents(components: ReadonlySet<string>) {
  return {
    button: PERFORMANCE_WORKLOADS.button.filter((name) => !components.has(name)),
    table: PERFORMANCE_WORKLOADS.table.filter((name) => !components.has(name))
  };
}

export function selectMarginalWorkload(name: string): ConsumerWorkload {
  return name === "Button" ? "table" : "button";
}

type MissingWorkloadComponents = ReturnType<typeof findMissingWorkloadComponents>;

export interface MeasurementConfiguration {
  readonly compression: typeof PERFORMANCE_COMPRESSION;
  readonly toolchain: Readonly<Record<string, string>>;
  readonly bundler: typeof PERFORMANCE_BUNDLER;
}

export interface AssetMeasurement {
  readonly id: string;
  readonly kind: "aggregate" | "component" | "shared" | "reference" | "consumer";
  readonly bytes: number;
  readonly gzipBytes: number;
  readonly sha256: string;
  readonly consumerBaselineId?: string;
}

export interface PerformanceMeasurement {
  readonly revision: string;
  readonly configuration: MeasurementConfiguration;
  readonly components: readonly string[];
  readonly assets: readonly AssetMeasurement[];
}

interface PerformanceRevisions {
  readonly base: string;
  readonly candidate: string;
}

interface SizeDelta {
  readonly bytes: number;
  readonly percent: number | null;
}

interface AssetComparison {
  readonly id: string;
  readonly kind: AssetMeasurement["kind"];
  readonly status: "addition" | "modification" | "removal" | "unchanged" | "unavailable";
  readonly base: AssetMeasurement | null;
  readonly candidate: AssetMeasurement | null;
  readonly rawDelta: SizeDelta | null;
  readonly gzipDelta: SizeDelta | null;
  readonly marginalGzipBytes?: { readonly base: number | null; readonly candidate: number | null };
  readonly sharedSource?: string;
  readonly requiresReview: boolean;
}

interface PerformanceReport {
  readonly revisions: PerformanceRevisions;
  readonly configuration: MeasurementConfiguration;
  readonly missingWorkloadComponents: { readonly base: MissingWorkloadComponents; readonly candidate: MissingWorkloadComponents };
  readonly assets: readonly AssetComparison[];
}

const REFERENCE_PREFIX = "reference:packages/docs/dist/reference/";
const ASSET_PREFIX = "asset:";
const GRID_ASSET = "asset:css/grid.css";
const GRID_ALIASES = new Set(GRID_COMPONENTS.map((name) => `component:${name}:css`));
const FIXED_ASSETS: Readonly<Record<string, AssetMeasurement["kind"]>> = {
  "aggregate:css": "aggregate",
  "aggregate:js": "aggregate",
  "asset:asset-manifest.json": "shared",
  "asset:css/reset.css": "shared",
  "asset:css/tokens.css": "shared",
  "asset:css/typography.css": "shared",
  [GRID_ASSET]: "shared",
  "asset:css/motion.css": "shared",
  "asset:css/utilities.css": "shared",
  "asset:esm/index.js": "shared",
  "asset:fonts/vui-glyphs.woff2": "shared",
  "asset:package/package.json": "shared",
  "reference:packages/ui/REFERENCE.md": "reference",
  [`${REFERENCE_PREFIX}INDEX.md`]: "reference",
  [`${REFERENCE_PREFIX}lifecycle.md`]: "reference",
  [`${REFERENCE_PREFIX}contracts.md`]: "reference",
  [`${REFERENCE_PREFIX}data.md`]: "reference",
  [`${REFERENCE_PREFIX}tokens.md`]: "reference"
};

const SAFE_ASSET_PATH = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9_]*$/;
const COMPONENT_ASSET = /^component:([A-Z][A-Za-z0-9_]*):asset:(.+)$/;
const REVISION = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const CONFIGURATION_KEY = /^[A-Za-z][A-Za-z0-9]*$/;
const CONFIGURATION_TEXT = /^[!-~](?:[ -~]*[!-~])?$/;
const TOOLCHAIN = ["node", "npm", "zlib", "esbuild", "rustc", "cargo", "sass", "typescript"] as const;
const REVIEW_THRESHOLDS = {
  component: { percent: 10, bytes: 64 },
  shared: { percent: 5, bytes: 128 }
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeBuildLock(lock: unknown): unknown {
  if (!isRecord(lock) || !isRecord(lock.packages) || !isRecord(lock.packages[""])) {
    throw new Error("Invalid workspace package lock");
  }
  const { version: _version, packages, ...metadata } = lock;
  const { version: _rootVersion, engines: _rootEngines, ...workspace } = lock.packages[""];
  const normalized: Record<string, unknown> = { ...packages, "": workspace };
  // Workspace versions describe built source, while registry dependency versions
  // and integrity hashes identify the actual shared build inputs.
  if (Array.isArray(workspace.workspaces)) {
    for (const location of workspace.workspaces) {
      if (typeof location !== "string" || !location.startsWith("packages/")) continue;
      const entry = normalized[location];
      if (isRecord(entry)) {
        const { version: _workspaceVersion, ...dependencies } = entry;
        normalized[location] = dependencies;
        // During the namespace migration only, compare the six known, local
        // package links by directory. Keep every registry and peer field.
        const id = location.slice("packages/".length);
        if (!["contracts", "data", "lifecycle", "styled", "styled-compiler", "ui"].includes(id)) continue;
        const legacy = id === "ui" ? "vespoli-ui" : "@vespoli/" + id;
        const name = dependencies.name;
        if (name !== legacy && name !== "@susanbdev/" + id) continue;
        const key = "node_modules/" + name;
        const link = normalized[key];
        if (!isDeepStrictEqual(link, { resolved: location, link: true })) {
          throw new Error("Unexpected workspace link for " + name);
        }
        const canonical = "node_modules/" + legacy;
        if (canonical !== key && Object.hasOwn(normalized, canonical)) throw new Error("Duplicate workspace link");
        delete normalized[key];
        normalized[canonical] = link;
        normalized[location] = { ...dependencies, name: legacy };
      }
    }
  }
  return { ...metadata, packages: normalized };
}

function isConfigurationText(value: unknown): value is string {
  return typeof value === "string" && CONFIGURATION_TEXT.test(value);
}

function readConfiguration(value: unknown, side: string): MeasurementConfiguration {
  if (!isRecord(value) || !isDeepStrictEqual(value.compression, PERFORMANCE_COMPRESSION)) {
    throw new Error(`Invalid ${side} compression configuration (expected gzip level 9)`);
  }
  if (!isDeepStrictEqual(value.bundler, PERFORMANCE_BUNDLER)) {
    throw new Error(`Invalid ${side} bundler configuration`);
  }
  const toolchain = value.toolchain;
  if (!isRecord(toolchain) || TOOLCHAIN.some((key) => !Object.hasOwn(toolchain, key))) {
    throw new Error(`Missing ${side} toolchain identity`);
  }
  const versions: [string, string][] = [];
  for (const key of Object.keys(toolchain).sort()) {
    const version = toolchain[key];
    if (!CONFIGURATION_KEY.test(key) || !isConfigurationText(version)) {
      throw new Error(`Invalid ${side} toolchain identity`);
    }
    versions.push([key, version]);
  }
  return {
    compression: PERFORMANCE_COMPRESSION,
    bundler: PERFORMANCE_BUNDLER,
    toolchain: Object.fromEntries(versions)
  };
}

function isSize(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function listExpectedAssets(
  components: ReadonlySet<string>, missing: MissingWorkloadComponents
): Map<string, AssetMeasurement["kind"]> {
  const expected = new Map(Object.entries(FIXED_ASSETS));
  for (const [workload, absent] of Object.entries(missing)) {
    if (!absent.length) {
      expected.set(`consumer:${workload}:css`, "consumer");
      expected.set(`consumer:${workload}:js`, "consumer");
    }
  }
  for (const name of components) {
    expected.set(`${REFERENCE_PREFIX}components/${name}.md`, "reference");
    expected.set(`component:${name}:asset:esm/subpaths/${name}.js`, "component");
    for (const format of ["css", "js"]) {
      expected.set(`component:${name}:${format}`, "component");
      if (!missing[selectMarginalWorkload(name)].length) {
        expected.set(`consumer:marginal:${name}:${format}`, "consumer");
      }
    }
  }
  return expected;
}

function isComponentPath(name: string, path: string): boolean {
  return SAFE_ASSET_PATH.test(path) && (
    (path.startsWith("esm/") && path.endsWith(`/${name}.js`)) ||
    path === `scss/components/_${toKebab(name)}.scss` ||
    path === `manifests/${name}.json`
  );
}

function readAsset(
  value: unknown,
  expected: ReadonlyMap<string, AssetMeasurement["kind"]>,
  side: string
): AssetMeasurement {
  if (!isRecord(value) || typeof value.id !== "string") {
    throw new Error(`Invalid ${side} asset identity`);
  }
  const { id, kind, bytes, gzipBytes, sha256, consumerBaselineId } = value;
  let expectedKind = expected.get(id);
  if (id.startsWith(ASSET_PREFIX) && SAFE_ASSET_PATH.test(id.slice(ASSET_PREFIX.length))) {
    expectedKind = "shared";
  }
  if (id.startsWith(REFERENCE_PREFIX) && SAFE_ASSET_PATH.test(id.slice(REFERENCE_PREFIX.length))) {
    expectedKind = "reference";
  }
  const [, name, path] = COMPONENT_ASSET.exec(id) ?? [];
  if (name && path && expected.has(`component:${name}:js`) && isComponentPath(name, path)) {
    expectedKind = "component";
  }
  if (expectedKind === undefined || kind !== expectedKind) {
    throw new Error(`Invalid ${side} asset identity or classification`);
  }
  if (!isSize(bytes) || !isSize(gzipBytes) || (bytes > 0 && gzipBytes === 0) ||
      typeof sha256 !== "string" || !DIGEST.test(sha256)) {
    throw new Error(`Invalid ${side} asset measurement for ${id}`);
  }
  if (id.startsWith("consumer:marginal:")) {
    const [, , name, format] = id.split(":");
    const workload = selectMarginalWorkload(name!);
    const expectedBaseline = `consumer:${workload}:${format}`;
    if (consumerBaselineId !== expectedBaseline) {
      throw new Error(`Invalid ${side} marginal consumer baseline for ${id}`);
    }
    return { id, kind: expectedKind, bytes, gzipBytes, sha256, consumerBaselineId: expectedBaseline };
  }
  if (consumerBaselineId !== undefined) {
    throw new Error(`Unexpected ${side} marginal consumer baseline for ${id}`);
  }
  return { id, kind: expectedKind, bytes, gzipBytes, sha256 };
}

function readMeasurement(value: unknown, revision: string, side: string) {
  if (value === null || value === undefined) {
    throw new Error(`Missing ${side} measurement evidence for ${revision}`);
  }
  if (!isRecord(value) || value.revision !== revision) {
    throw new Error(`${side} measurement evidence does not match revision ${revision}`);
  }
  if (!Array.isArray(value.components) || value.components.length === 0 || !Array.isArray(value.assets)) {
    throw new Error(`Missing or invalid ${side} asset and component inventories`);
  }
  const configuration = readConfiguration(value.configuration, side);
  const components = new Set<string>();
  for (const name of value.components) {
    if (typeof name !== "string" || !COMPONENT_NAME.test(name) || components.has(name)) {
      throw new Error(`Invalid or duplicate ${side} component identity`);
    }
    components.add(name);
  }
  const missing = findMissingWorkloadComponents(components);
  const expected = listExpectedAssets(components, missing);
  const assets = new Map<string, AssetMeasurement>();
  for (const input of value.assets) {
    const asset = readAsset(input, expected, side);
    if (assets.has(asset.id)) {
      throw new Error(`Duplicate ${side} asset identity ${asset.id}`);
    }
    assets.set(asset.id, asset);
  }
  for (const id of expected.keys()) {
    if (!assets.has(id)) {
      throw new Error(`Missing ${side} asset measurement for ${id}`);
    }
  }
  return { configuration, assets, missing };
}

function compareSize(base: number | undefined, candidate: number | undefined): SizeDelta {
  // An observed removal accounts for the full cost of the old asset identity.
  const bytes = candidate === undefined ? -base! : base === undefined ? candidate : candidate - base;
  const percent = base === undefined || base === 0 ? null : (bytes / base) * 100;
  return { bytes: bytes === 0 ? 0 : bytes, percent };
}

function exceedsThreshold(
  kind: AssetMeasurement["kind"],
  base: number,
  delta: number
): boolean {
  if (kind !== "component" && kind !== "shared") return false;
  const { bytes, percent } = REVIEW_THRESHOLDS[kind];
  // Integer arithmetic preserves strict boundaries. A measured zero has no
  // display percentage, but any positive increase exceeds its relative cutoff.
  return delta > bytes && BigInt(delta) * 100n > BigInt(base) * BigInt(percent);
}

function computeMarginalCost(
  asset: AssetMeasurement | undefined,
  assets: ReadonlyMap<string, AssetMeasurement>
): number | null {
  return asset?.consumerBaselineId === undefined
    ? null
    : asset.gzipBytes - assets.get(asset.consumerBaselineId)!.gzipBytes;
}

function matchesGrid(asset: AssetMeasurement | undefined, assets: ReadonlyMap<string, AssetMeasurement>): boolean {
  const grid = assets.get(GRID_ASSET);
  return Boolean(asset && grid && asset.sha256 === grid.sha256 && asset.bytes === grid.bytes && asset.gzipBytes === grid.gzipBytes);
}

export function comparePerformance(
  baseEvidence: unknown,
  candidateEvidence: unknown,
  revisions: PerformanceRevisions
): PerformanceReport {
  if (!REVISION.test(revisions.base) || !REVISION.test(revisions.candidate)) {
    throw new Error("Expected immutable full Git revisions for performance comparison");
  }
  const base = readMeasurement(baseEvidence, revisions.base, "base");
  const candidate = readMeasurement(candidateEvidence, revisions.candidate, "candidate");
  if (!isDeepStrictEqual(base.configuration.toolchain, candidate.configuration.toolchain)) {
    throw new Error("Base and candidate measurement configurations or toolchains differ");
  }
  const ids = [...new Set([...base.assets.keys(), ...candidate.assets.keys()])].sort();
  const assets = ids.map((id): AssetComparison => {
    const previous = base.assets.get(id);
    const next = candidate.assets.get(id);
    const kind = (previous ?? next!).kind;
    const baseline = previous?.consumerBaselineId ?? next?.consumerBaselineId ?? id;
    const workload = /^consumer:(button|table):/.exec(baseline)?.[1] as ConsumerWorkload | undefined;
    const unavailable = workload && (base.missing[workload].length || candidate.missing[workload].length);
    const gridAlias = GRID_ALIASES.has(id) && matchesGrid(previous, base.assets) && matchesGrid(next, candidate.assets);
    const sameContent = previous?.sha256 === next?.sha256;
    const rawDelta = compareSize(previous?.bytes, next?.bytes);
    const gzipDelta = compareSize(previous?.gzipBytes, next?.gzipBytes);
    if (sameContent && (rawDelta.bytes !== 0 || gzipDelta.bytes !== 0)) {
      throw new Error(`Inconsistent sizes for identical content in ${id}`);
    }
    const status = unavailable ? "unavailable" : !previous ? "addition" : !next ? "removal" : sameContent ? "unchanged" : "modification";
    const hasMarginalCost = Boolean(previous?.consumerBaselineId || next?.consumerBaselineId);
    return {
      id,
      kind,
      status,
      base: previous ?? null,
      candidate: next ?? null,
      rawDelta: unavailable ? null : rawDelta,
      gzipDelta: unavailable ? null : gzipDelta,
      ...(hasMarginalCost ? {
        marginalGzipBytes: {
          base: computeMarginalCost(previous, base.assets),
          candidate: computeMarginalCost(next, candidate.assets)
        }
      } : {}),
      ...(gridAlias ? { sharedSource: GRID_ASSET } : {}),
      requiresReview: Boolean(!gridAlias && previous && next && exceedsThreshold(kind, previous.gzipBytes, gzipDelta.bytes))
    };
  });
  return {
    revisions: { base: revisions.base, candidate: revisions.candidate },
    configuration: base.configuration,
    missingWorkloadComponents: { base: base.missing, candidate: candidate.missing },
    assets
  };
}

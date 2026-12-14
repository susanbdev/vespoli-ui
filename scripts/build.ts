import "./require-node.mjs";
import { emitPackages } from "./emit-packages.ts";
import fs from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import {
  buildAgentManifest,
  buildAssetManifest,
  buildCssArtifacts,
  buildTokenManifest,
  compileModule,
  createDeterministicSourceMap,
  emitScssBundle
} from "../packages/styled-compiler/src/index.ts";
import type {
  ComponentAst,
  ExplicitSpecInput,
  ProseFonts
} from "../packages/styled-compiler/src/index.ts";
import {
  computeContractDigest,
  emitOpenApiDocument,
  serializeOpenApiDocument
} from "../packages/contracts/src/openapi.ts";
import {
  generateStandaloneValidators,
  generateTypeScriptBindings
} from "../packages/contracts/src/codegen.ts";
import { REFERENCE_API_CONTRACT } from "../packages/contracts/src/conformance.ts";
import { EdgeDeploymentsListSchema } from "../packages/docs/src/edge-contract.ts";
import { parseExamples } from "../packages/docs/src/site/examples.mjs";
import { generateAllDocumentation } from "../packages/docs/src/generator.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");
const UI_SRC = path.join(REPO_ROOT, "packages", "ui", "src");
const ROOT_DIST = path.join(REPO_ROOT, "dist");
const PKG_DIST = path.join(REPO_ROOT, "packages", "ui", "dist");
const requireFont = createRequire(import.meta.url);

function readPackageVersion(id: "ui" | "lifecycle" | "contracts" | "data" | "router"): string {
  const metadata = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "packages", id, "package.json"), "utf8"));
  if (metadata.name !== "@susanbdev/" + id || typeof metadata.version !== "string") {
    throw new Error("Invalid package identity for " + id);
  }
  return metadata.version;
}

function readProseFont(name: keyof ProseFonts): ProseFonts[keyof ProseFonts] {
  const source = `@fontsource-variable/${name}`;
  return {
    bytes: fs.readFileSync(requireFont.resolve(`${source}/files/${name}-latin-wght-normal.woff2`)),
    notice: fs.readFileSync(path.join(path.dirname(requireFont.resolve(`${source}/package.json`)), "LICENSE"), "utf8")
  };
}

const SOURCE_MODULES = [
  "grid.tsx",
  "layout.tsx",
  "typography.tsx",
  "controls.tsx",
  "forms.tsx",
  "selection.tsx",
  "filter.tsx",
  "table.tsx",
  "data.tsx",
  "status.tsx",
  "overlay.tsx",
  "canvas.tsx",
  "transitions.ts",
  "a11y.ts",
  "index.ts"
] as const;

const EXPLICIT_COMPONENT_SPECS: ReadonlyArray<ExplicitSpecInput> = [
  {
    name: "Container",
    tag: "<div>",
    module: "grid",
    styleProps: [{ name: "fluid", values: ["true", "false", "sm", "md", "lg", "xl", "xxl"] }],
    scssVars: ["$GridGutter", "$ContainerSm", "$ContainerMd", "$ContainerLg", "$ContainerXl", "$ContainerXxl"]
  },
  {
    name: "Row",
    tag: "<div>",
    module: "grid",
    styleProps: [
      { name: "gutter", values: ["0", "1", "2", "3", "4", "5", "6"] },
      { name: "rowGutter", values: ["0", "1", "2", "3", "4", "5", "6"] },
      { name: "align", values: ["start", "center", "end", "stretch"] }
    ],
    scssVars: ["$GridColumns", "$GridGutter"]
  },
  {
    name: "Col",
    tag: "<div>",
    module: "grid",
    styleProps: [
      { name: "xs..xxl", values: ["1..12", "full"] },
      { name: "offsetXs..offsetXxl", values: ["0..11"] }
    ],
    scssVars: ["$GridColumns"]
  },
  {
    name: "Heading",
    tag: "<h1>..<h6>",
    module: "layout",
    styleProps: [
      { name: "level", values: ["1", "2", "3", "4", "5", "6"] },
      { name: "size", values: ["xs", "sm", "md", "lg", "xl"] }
    ],
    scssVars: []
  },
  {
    name: "Crumb",
    tag: "<a>|<span>",
    module: "layout",
    styleProps: [{ name: "current", values: ["true", "false"] }],
    scssVars: ["$CrumbGap"]
  },
  {
    name: "Segment",
    tag: "<button>",
    module: "controls",
    styleProps: [
      { name: "active", values: ["true", "false"] },
      { name: "compact", values: ["true", "false"] }
    ],
    scssVars: ["$SegmentMinHeight", "$SegmentPaddingY", "$SegmentPaddingX", "$SegmentRadius"]
  },
  {
    name: "Tab",
    tag: "<button>",
    module: "controls",
    styleProps: [{ name: "active", values: ["true", "false"] }],
    scssVars: ["$TabGap", "$TabMinHeight", "$TabPaddingY", "$TabPaddingX"]
  },
  {
    name: "Pagination",
    tag: "<nav>",
    module: "controls",
    styleProps: [
      { name: "hasPrev", values: ["true", "false"] },
      { name: "hasNext", values: ["true", "false"] }
    ],
    scssVars: ["$PaginationGap"],
    composedComponents: ["Button"]
  },
  {
    name: "FacetList",
    tag: "<ul>",
    module: "filter",
    styleProps: [{ name: "selectedKeys", values: ["Set<string>"] }],
    scssVars: ["$FacetListGap"],
    composedComponents: ["FacetItem"]
  },
  {
    name: "FacetItem",
    tag: "<li>",
    module: "filter",
    styleProps: [
      { name: "selected", values: ["true", "false"] },
      { name: "excluded", values: ["true", "false"] }
    ],
    scssVars: ["$FacetItemGap", "$FacetItemRadius"]
  },
  {
    name: "Chip",
    tag: "<button>",
    module: "filter",
    styleProps: [{ name: "operator", values: ["in", "not"] }],
    scssVars: ["$ChipGap", "$ChipMinHeight", "$ChipPaddingY", "$ChipPaddingX", "$ChipRadius"]
  },
  {
    name: "TableBody",
    tag: "<tbody>",
    module: "table",
    styleProps: [],
    scssVars: []
  },
  {
    name: "TableRow",
    tag: "<tr>",
    module: "table",
    styleProps: [{ name: "selected", values: ["true", "false"] }],
    scssVars: []
  },
  {
    name: "VirtualSpacer",
    tag: "<tr>",
    module: "table",
    styleProps: [{ name: "bit", values: ["0..17"] }],
    scssVars: []
  },
  {
    name: "TreeRow",
    tag: "<tr>",
    module: "table",
    styleProps: [
      { name: "level", values: ["1..8"] },
      { name: "expanded", values: ["true", "false"] }
    ],
    scssVars: []
  },
  {
    name: "PropertyItem",
    tag: "<div>",
    module: "data",
    styleProps: [{ name: "mono", values: ["true", "false"] }],
    scssVars: ["$PropertyItemGap"]
  },
  {
    name: "JsonTree",
    tag: "<ul>",
    module: "data",
    styleProps: [],
    scssVars: ["$JsonTreeRadius"]
  },
  {
    name: "Icon",
    tag: "<span>",
    module: "status",
    styleProps: [
      {
        name: "name",
        values: [
          "chevron-right",
          "chevron-down",
          "chevron-left",
          "chevron-up",
          "check",
          "close",
          "sort",
          "dot",
          "shield",
          "branch",
          "lock",
          "merkle",
          "commit",
          "snapshot",
          "alert",
          "terminal"
        ]
      },
      { name: "size", values: ["sm", "md", "lg"] }
    ],
    scssVars: []
  },
  {
    name: "Dialog",
    tag: "<dialog>",
    module: "overlay",
    styleProps: [
      { name: "open", values: ["true", "false"] },
      { name: "loading", values: ["true", "false"] }
    ],
    scssVars: ["$DialogPaddingY", "$DialogPaddingX", "$DialogRadius"]
  },
  {
    name: "Inspector",
    tag: "<dialog>",
    module: "overlay",
    styleProps: [
      { name: "open", values: ["true", "false"] },
      { name: "drawer", values: ["right", "bottom"] },
      { name: "loading", values: ["true", "false"] }
    ],
    scssVars: ["$InspectorPaddingY", "$InspectorPaddingX", "$InspectorRadius"]
  },
  {
    name: "CanvasStage",
    tag: "<canvas>",
    module: "canvas",
    styleProps: [],
    scssVars: ["$CanvasStageRadius"]
  },
  {
    name: "RangeBar",
    tag: "<canvas>",
    module: "canvas",
    styleProps: [],
    scssVars: ["$RangeBarRadius"]
  },
  {
    name: "HeatmapCanvas",
    tag: "<canvas>",
    module: "canvas",
    styleProps: [],
    scssVars: ["$HeatmapCanvasRadius"]
  },
  {
    name: "Link",
    tag: "<a>",
    module: "typography",
    styleProps: [{ name: "variant", values: ["default", "muted", "quiet"] }],
    scssVars: []
  },
  {
    name: "Combobox",
    tag: "<input>",
    module: "selection",
    styleProps: [
      { name: "compact", values: ["true", "false"] },
      { name: "invalid", values: ["true", "false"] }
    ],
    scssVars: ["$ComboboxMinHeight"]
  },
  {
    name: "Listbox",
    tag: "<ul>",
    module: "selection",
    styleProps: [{ name: "floating", values: ["true", "false"] }],
    scssVars: ["$ListboxGap"]
  },
  {
    name: "Option",
    tag: "<li>",
    module: "selection",
    styleProps: [
      { name: "selected", values: ["true", "false"] },
      { name: "highlighted", values: ["true", "false"] }
    ],
    scssVars: ["$OptionMinHeight"]
  },
  {
    name: "Typeahead",
    tag: "<input>",
    module: "selection",
    styleProps: [
      { name: "compact", values: ["true", "false"] },
      { name: "invalid", values: ["true", "false"] }
    ],
    scssVars: ["$TypeaheadMinHeight"]
  },
  {
    name: "Popover",
    tag: "<div>",
    module: "overlay",
    styleProps: [{ name: "mode", values: ["auto", "manual"] }],
    scssVars: ["$PopoverPaddingY", "$PopoverPaddingX"]
  },
  {
    name: "Tooltip",
    tag: "<span>",
    module: "overlay",
    styleProps: [{ name: "placement", values: ["top", "bottom", "left", "right"] }],
    scssVars: ["$TooltipRadius"]
  },
  {
    name: "List",
    tag: "<ul>|<ol>",
    module: "data",
    styleProps: [
      { name: "ordered", values: ["true", "false"] },
      { name: "divided", values: ["true", "false"] },
      { name: "marker", values: ["none", "disc", "decimal"] }
    ],
    scssVars: ["$ListGap"]
  }
];

export function buildAll(): {
  stylesCssGzipBytes: number;
  woff2Bytes: number;
  buttonGzipBytes: number;
  componentCount: number;
} {
  fs.rmSync(ROOT_DIST, { recursive: true, force: true });
  fs.rmSync(PKG_DIST, { recursive: true, force: true });

  const esmDir = path.join(ROOT_DIST, "esm");
  const subpathsDir = path.join(esmDir, "subpaths");
  const scssDir = path.join(ROOT_DIST, "scss");
  fs.mkdirSync(subpathsDir, { recursive: true });
  fs.mkdirSync(scssDir, { recursive: true });

  const allComponents: ComponentAst[] = [];
  const componentModuleMap = new Map<string, string>();

  for (const fileName of SOURCE_MODULES) {
    const absPath = path.join(UI_SRC, fileName);
    const stem = fileName.replace(/\.(tsx|ts)$/, "");
    const raw = fs.readFileSync(absPath, "utf8");

    const compiled = compileModule(raw, stem, {
      isUiPackage: true,
      emitPerComponentReexports: true
    });
    if (compiled.diagnostics.length > 0) {
      const formatted = compiled.diagnostics
        .map((d) => `${fileName}:${d.line ?? 0} ${d.code}: ${d.message}`)
        .join("\n");
      throw new Error(`Compilation failed:\n${formatted}`);
    }

    fs.writeFileSync(path.join(esmDir, `${stem}.js`), compiled.esmCode, "utf8");
    fs.writeFileSync(
      path.join(esmDir, `${stem}.js.map`),
      createDeterministicSourceMap(`${stem}.js`, `../../packages/ui/src/${fileName}`),
      "utf8"
    );

    const modSubDir = path.join(esmDir, stem);
    for (const [compName, singleJs] of Object.entries(compiled.perComponentEsm)) {
      fs.mkdirSync(modSubDir, { recursive: true });
      fs.writeFileSync(path.join(modSubDir, `${compName}.js`), singleJs, "utf8");
      // Point subpath directly to isolated single-component ESM module!
      componentModuleMap.set(compName, `../${stem}/${compName}.js`);
    }

    for (const comp of compiled.components) {
      allComponents.push(comp);
      if (!componentModuleMap.has(comp.name)) {
        componentModuleMap.set(comp.name, `../${stem}.js`);
      }
    }

    const fnExports = raw.matchAll(/export\s+(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/g);
    for (const match of fnExports) {
      const exportedName = match[1];
      if (exportedName && !componentModuleMap.has(exportedName)) {
        componentModuleMap.set(exportedName, `../${stem}.js`);
      }
    }
  }

  for (const [compName, relTarget] of componentModuleMap.entries()) {
    const normalizedTarget = relTarget.startsWith("./")
      ? `../${relTarget.slice(2)}`
      : relTarget;
    fs.writeFileSync(
      path.join(subpathsDir, `${compName}.js`),
      `export { ${compName}, ${compName} as default } from ${JSON.stringify(normalizedTarget)};\n`,
      "utf8"
    );
  }

  const scssBundle = emitScssBundle(allComponents);
  for (const [relFile, content] of Object.entries(scssBundle.files)) {
    const outFile = path.join(scssDir, relFile);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, content, "utf8");
  }

  const { stylesCss, fontBytes, fontManifest } = buildCssArtifacts(
    scssDir,
    ROOT_DIST,
    allComponents,
    {
      "instrument-sans": readProseFont("instrument-sans"),
      fraunces: readProseFont("fraunces")
    }
  );

  const { manifest, agentMarkdown } = buildAgentManifest(
    allComponents,
    EXPLICIT_COMPONENT_SPECS
  );
  const version = readPackageVersion("ui");
  function writeUiManifest(file: string, metadata: { readonly version: string }): void {
    fs.writeFileSync(path.join(ROOT_DIST, file), JSON.stringify({ ...metadata, version }, null, 2) + "\n", "utf8");
  }
  writeUiManifest("manifest.json", manifest);
  writeUiManifest("tokens-manifest.json", buildTokenManifest());
  // The compiler also emits a standalone font manifest. Stamp the package
  // version before computing the checksums of the UI assets.
  if (fontManifest.version !== version) writeUiManifest("font-manifest.json", fontManifest);

  buildLifecycleDist();
  buildContractsDist();
  buildDataDist();
  buildRouterDist();
  for (const name of ["styled", "styled-compiler"]) {
    fs.rmSync(path.join(REPO_ROOT, "packages", name, "dist"), { recursive: true, force: true });
  }
  emitPackages(REPO_ROOT, esmDir, componentModuleMap);

  const examples = fs.readFileSync(path.join(REPO_ROOT, "packages/docs/src/examples.tsx"), "utf8");
  generateAllDocumentation(REPO_ROOT, parseExamples(examples).map(({ id }) => id));

  writeUiManifest("asset-manifest.json", buildAssetManifest(ROOT_DIST));

  fs.writeFileSync(
    path.join(REPO_ROOT, "packages", "ui", "REFERENCE.md"),
    agentMarkdown,
    "utf8"
  );

  copyDirectory(ROOT_DIST, PKG_DIST);

  const stylesCssGzipBytes = zlib.gzipSync(Buffer.from(stylesCss, "utf8"), {
    level: 9
  }).length;
  const buttonJs = fs.readFileSync(
    path.join(esmDir, "controls", "Button.js"),
    "utf8"
  );
  const buttonGzipBytes = zlib.gzipSync(Buffer.from(buttonJs, "utf8"), {
    level: 9
  }).length;

  return {
    stylesCssGzipBytes,
    woff2Bytes: fontBytes.length,
    buttonGzipBytes,
    componentCount: manifest.components.length
  };
}

function stripTsPackageDir(srcDir: string, distDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });
  for (const file of fs.readdirSync(srcDir).sort()) {
    if (!file.endsWith(".ts")) continue;
    const raw = fs.readFileSync(path.join(srcDir, file), "utf8");
    const js = stripTypeScriptTypes(raw, { mode: "strip" }).replace(
      /(from\s+["']\.[^"']*?)\.ts(["'])/g,
      "$1.js$2"
    );
    const stem = file.replace(/\.ts$/, "");
    fs.writeFileSync(path.join(distDir, `${stem}.js`), js, "utf8");
  }
}

function buildLifecycleDist(): void {
  const lcSrc = path.join(REPO_ROOT, "packages", "lifecycle", "src");
  const lcDist = path.join(REPO_ROOT, "packages", "lifecycle", "dist");
  if (!fs.existsSync(lcSrc)) return;
  stripTsPackageDir(lcSrc, lcDist);
  const lcManifest = {
    schemaVersion: 1,
    package: "@susanbdev/lifecycle",
    version: readPackageVersion("lifecycle"),
    ssrSafe: true,
    coreCoupling: false,
    telemetry: false,
    hooks: [
      {
        name: "usePaint",
        subpath: "@susanbdev/lifecycle/paint",
        events: ["onFirstPaint", "onFirstContentfulPaint", "onUnavailable"],
        source: "performance-observer",
        ssrBehavior: "no-op (reports unavailable only in non-SSR effect when unsupported)"
      },
      {
        name: "useRender",
        subpath: "@susanbdev/lifecycle/render",
        events: ["onFirstCommit", "onCommit", "onRerender"],
        source: "react-commit | react-profiler",
        ssrBehavior: "no-op (commits observed post-hydration in browser)"
      },
      {
        name: "useMotion",
        subpath: "@susanbdev/lifecycle/motion",
        events: ["onTransitionStart", "onTransitionReady", "onTransitionEnd", "onTransitionCancel"],
        source: "view-transition | css-transition",
        ssrBehavior: "SSR-safe import; transitions execute synchronously with unsupported outcome without document"
      },
      {
        name: "useOperation",
        subpath: "@susanbdev/lifecycle/operation",
        events: ["onLoadingStart", "onLoadingEnd", "onSuccess", "onError", "onCancel"],
        source: "operation",
        ssrBehavior: "SSR-safe import; cleans up active AbortControllers on unmount"
      }
    ]
  };
  fs.writeFileSync(
    path.join(lcDist, "manifest.json"),
    JSON.stringify(lcManifest, null, 2) + "\n",
    "utf8"
  );
}

function buildContractsDist(): void {
  const ctSrc = path.join(REPO_ROOT, "packages", "contracts", "src");
  const ctDist = path.join(REPO_ROOT, "packages", "contracts", "dist");
  if (!fs.existsSync(ctSrc)) return;
  stripTsPackageDir(ctSrc, ctDist);

  const doc30 = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.0.3" });
  const doc31 = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.1.0" });
  const bindings31 = generateTypeScriptBindings(doc31);
  const standaloneArtifact = generateStandaloneValidators(
    [REFERENCE_API_CONTRACT, EdgeDeploymentsListSchema],
    { minify: true, exportName: "REFERENCE_VALIDATORS" }
  );

  fs.writeFileSync(
    path.join(ctDist, "openapi-3.0.json"),
    serializeOpenApiDocument(doc30),
    "utf8"
  );
  fs.writeFileSync(
    path.join(ctDist, "openapi-3.1.json"),
    serializeOpenApiDocument(doc31),
    "utf8"
  );
  fs.writeFileSync(
    path.join(ctDist, "reference-bindings.d.ts"),
    bindings31,
    "utf8"
  );
  fs.writeFileSync(
    path.join(ctDist, "reference-validators.js"),
    standaloneArtifact.code,
    "utf8"
  );
  fs.writeFileSync(
    path.join(ctDist, "reference-validators.d.ts"),
    standaloneArtifact.dtsCode,
    "utf8"
  );

  const ctManifest = {
    schemaVersion: 1,
    package: "@susanbdev/contracts",
    version: readPackageVersion("contracts"),
    coreCoupling: false,
    browserSafeEntrypoints: [
      "@susanbdev/contracts",
      "@susanbdev/contracts/schema",
      "@susanbdev/contracts/openapi",
      "@susanbdev/contracts/validator",
      "@susanbdev/contracts/reference-validators"
    ],
    buildTimeEntrypoints: [
      "@susanbdev/contracts/codegen",
      "@susanbdev/contracts/conformance"
    ],
    referenceContract: {
      title: REFERENCE_API_CONTRACT.info.title,
      version: REFERENCE_API_CONTRACT.info.version,
      openApi30Digest: computeContractDigest(doc30),
      openApi31Digest: computeContractDigest(doc31),
      standaloneValidatorsDigest: standaloneArtifact.digest,
      standaloneValidatorCount: standaloneArtifact.validatorKeys.length,
      operations: Object.values(doc31.paths).flatMap((p) =>
        Object.entries(p)
          .filter(([, op]) => Boolean(op))
          .map(([method, op]) => ({
            method: method.toUpperCase(),
            operationId: op!.operationId,
            summary: op!.summary
          }))
      )
    }
  };
  fs.writeFileSync(
    path.join(ctDist, "manifest.json"),
    JSON.stringify(ctManifest, null, 2) + "\n",
    "utf8"
  );
}

function buildDataDist(): void {
  const dtSrc = path.join(REPO_ROOT, "packages", "data", "src");
  const dtDist = path.join(REPO_ROOT, "packages", "data", "dist");
  if (!fs.existsSync(dtSrc)) return;
  stripTsPackageDir(dtSrc, dtDist);

  const dtManifest = {
    schemaVersion: 1,
    package: "@susanbdev/data",
    version: readPackageVersion("data"),
    ssrSafe: true,
    coreCoupling: false,
    telemetry: false,
    subpaths: [
      "@susanbdev/data",
      "@susanbdev/data/client",
      "@susanbdev/data/query",
      "@susanbdev/data/ssr"
    ],
    capabilities: [
      "AbortSignal + deterministic timeout propagation",
      "Normalized TransportError / RequestTimeoutError / RequestAbortedError / HttpStatusError / ContractValidationError",
      "Origin-scoped Bearer credential attachment",
      "Idempotent GET/HEAD retry vs non-retried mutation guard",
      "Cursor and offset TanStack Query infiniteQueryOptions factories",
      "Optimistic cache snapshot, update, rollback, and invalidation",
      "Request-isolated SSR QueryClient and XSS-safe hydration state serialization"
    ]
  };
  fs.writeFileSync(
    path.join(dtDist, "manifest.json"),
    JSON.stringify(dtManifest, null, 2) + "\n",
    "utf8"
  );
}

function buildRouterDist(): void {
  const rtSrc = path.join(REPO_ROOT, "packages", "router", "src");
  const rtDist = path.join(REPO_ROOT, "packages", "router", "dist");
  if (!fs.existsSync(rtSrc)) return;
  stripTsPackageDir(rtSrc, rtDist);

  const rtManifest = {
    schemaVersion: 1,
    package: "@susanbdev/router",
    version: readPackageVersion("router"),
    ssrSafe: true,
    coreCoupling: "zero",
    telemetry: false,
    browserSafeEntrypoints: [
      "@susanbdev/router",
      "@susanbdev/router/query",
      "@susanbdev/router/assets",
      "@susanbdev/router/react"
    ],
    buildTimeEntrypoints: [
      "@susanbdev/router/fs",
      "@susanbdev/router/ssg",
      "@susanbdev/router/vite",
      "@susanbdev/router/esbuild"
    ],
    hooks: [
      "onRouteTransitionStart",
      "onPreAnimationTransitionStart",
      "onPreAnimationTransitionEnd",
      "onTransitionAnimationStart",
      "onTransitionAnimationEnd",
      "onRouteTransitionEnd"
    ],
    capabilities: [
      "Unified single-router createRouter() with Navigation API, History API fallback, and headless SSR/SSG stack",
      "Native <a href> and @susanbdev/ui <Link href> interception without href rewrites",
      "Six deterministic View Transition and pre-animation lifecycle hooks",
      "Static remote asset optimizer with L1 LRU, L2 JSON/HTML Cache Storage, bounded decode, and network-aware prefetch",
      "Standalone prototype-safe typed query parameter codecs with microtask batching",
      "Provider-free React bindings with fail-closed SSR RouterScope, useRouter, and useHistory escape hatches",
      "Optional Next.js App Router FS compiler, dual-mode SSG, hardened zero-React HTML-swap, and Vite/esbuild plugins"
    ]
  };
  fs.writeFileSync(
    path.join(rtDist, "manifest.json"),
    JSON.stringify(rtManifest, null, 2) + "\n",
    "utf8"
  );
}

function copyDirectory(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const stats = buildAll();
  console.log(
    `[build] Built ${stats.componentCount} components | styles.css gzip=${stats.stylesCssGzipBytes}B | vui-glyphs.woff2=${stats.woff2Bytes}B | Button.js gzip=${stats.buttonGzipBytes}B`
  );
}

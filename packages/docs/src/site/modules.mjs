// Ecosystem Overview and Submodule Documentation Pages: state, router, and compiler.
import { createElement as h } from "react";
import {
  Alert, Badge, Card, CodeBlock, HeaderCell, Heading, List, ListItem,
  Paragraph, Stack, Table, TableBody, TableCell, TableHead, TableRow
} from "../../../ui/dist/esm/index.js";
import { renderLocalLink as link } from "./page.mjs";
import { slugifyHeading } from "./navigation.mjs";

function renderHeading(title, level = 2) {
  return h(Heading, { level, id: slugifyHeading(title) }, title);
}

function collectToc(nodes) {
  const toc = [];
  for (const node of nodes) {
    if (!node || typeof node !== "object" || !node.props) continue;
    const { level, id, children: label } = node.props;
    if ((level === 2 || level === 3) && typeof id === "string" && typeof label === "string") {
      toc.push({ id, label, level });
    }
  }
  return toc;
}

function renderCodePanel(label, source) {
  return h("div", { className: "docs-code-card" },
    h("div", { className: "docs-code-head" }, h("span", { className: "docs-pane-title" }, label)),
    h(CodeBlock, null, h("code", null, source)));
}

function renderDataGrid(caption, columns, rows) {
  return h("div", { className: "docs-table-scroll", tabIndex: 0, role: "region", "aria-label": caption },
    h(Table, { className: "docs-props-table" },
      h("caption", { className: "benchmark-caption" }, caption),
      h(TableHead, null, h(TableRow, null, ...columns.map((c) => h(HeaderCell, { key: c, scope: "col" }, c)))),
      h(TableBody, null, ...rows.map((cells, idx) =>
        h(TableRow, { key: idx },
          h(HeaderCell, { scope: "row" }, cells[0]),
          ...cells.slice(1).map((cell, ci) => h(TableCell, { key: ci }, cell)))))));
}

export function buildOverviewPage({ componentCount, buttonImports }) {
  const children = [
    renderHeading("Four-submodule architecture"),
    h("div", { className: "docs-pillar-grid docs-pillar-grid--four" },
      h("article", { className: "docs-pillar-card" },
        h("span", { className: "docs-pillar-pkg" }, "@susanbdev/ui"),
        h("p", { className: "docs-pillar-title" }, `${componentCount} Stateless Primitives`),
        h("p", { className: "docs-pillar-desc" }, "Accessible React primitives where 1 JSX tag maps to 1 native HTML element with zero runtime CSS generation and strict style-src 'self' CSP."),
        link("ui/", `Browse all ${componentCount} components`)),
      h("article", { className: "docs-pillar-card" },
        h("span", { className: "docs-pillar-pkg" }, "@susanbdev/state"),
        h("p", { className: "docs-pillar-title" }, "Pinia-Style Reactive State"),
        h("p", { className: "docs-pillar-desc" }, "Fine-grained Object.is selector subscriptions, cached getters, scoped SSR hydration, and O(1) indexed record collections in 1.7 KiB gzip."),
        link("state/", "Read State documentation")),
      h("article", { className: "docs-pillar-card" },
        h("span", { className: "docs-pillar-pkg" }, "@susanbdev/router"),
        h("p", { className: "docs-pillar-title" }, "FS Router & Deterministic Hooks"),
        h("p", { className: "docs-pillar-desc" }, "Next.js-style file-system routing with built-in asset fetch caching, hover prefetching, and navigation, view transition, and animation lifecycle hooks."),
        link("router/", "Read Router documentation")),
      h("article", { className: "docs-pillar-card" },
        h("span", { className: "docs-pillar-pkg" }, "@susanbdev/compiler"),
        h("p", { className: "docs-pillar-title" }, "Zero-Runtime SSR & SCSS Compiler"),
        h("p", { className: "docs-pillar-desc" }, "Build-time CSS-in-JS to SCSS decomposition (0ms runtime CSS) plus aggressive chunk prefetching coalesced into a single cacheable super-bundle."),
        link("compiler/", "Read Compiler documentation"))
    ),
    renderHeading("Quickstart"),
    h(Paragraph, null, "Compose stateless @susanbdev/ui primitives with @susanbdev/state stores and strict CSP. Load the compiled stylesheet once or import granular per-component CSS."),
    renderCodePanel("App.tsx -- ui + state", [
      'import "@susanbdev/ui/styles.css";',
      'import { Button, Badge, Toolbar } from "@susanbdev/ui";',
      'import { defineStore } from "@susanbdev/state";',
      "",
      'const useDeployStore = defineStore("deploy", {',
      '  state: () => ({ count: 0, status: "ready" as const }),',
      "  getters: { label: (s) => `Deploys: ${s.count}` },",
      "  actions: { bump() { this.count += 1; } }",
      "});",
      "",
      "export function DeployBar() {",
      "  const label = useDeployStore((s) => s.label);",
      "  const bump = useDeployStore((s) => s.bump);",
      "  return (",
      "    <Toolbar>",
      '      <Badge tone="success">{label}</Badge>',
      '      <Button type="button" variant="primary" onClick={bump}>Deploy</Button>',
      "    </Toolbar>",
      "  );",
      "}"
    ].join("\n")),
    renderHeading("Granular CSS imports"),
    h(Paragraph, null, "For minimal payloads, replace the aggregate stylesheet with the exact ordered dependency list generated by @susanbdev/compiler."),
    renderCodePanel("Button granular imports", buttonImports),
    renderHeading("Explore the stack"),
    h(List, null,
      h(ListItem, null, link("ui/", `Visual UI Directory (${componentCount} live components)`)),
      h(ListItem, null, link("cookbook/account-settings-form/", "Try the Account Settings Form recipe")),
      h(ListItem, null, link("cookbook/", "Open the Full-Stack Ecosystem Cookbook")),
      h(ListItem, null, link("benchmarks/", "Inspect Submodule Benchmarks & Live Browser Race Arena")),
      h(ListItem, null, link("foundations/", "Design tokens, fonts, and 12-column grid")),
      h(ListItem, null, link("architecture/", "Seven Architectural Laws"))
    )
  ];
  return {
    title: "Vespoli Ecosystem Documentation",
    eyebrow: "4-Submodule Zero-Runtime React Stack",
    lead: "Build strict-CSP, SSG/SSR-fast React applications with @susanbdev/ui, @susanbdev/state, @susanbdev/router, and @susanbdev/compiler.",
    toc: collectToc(children),
    children
  };
}

export function buildStatePages() {
  return [
    {
      route: "state/",
      title: "Reactive State (@susanbdev/state)",
      eyebrow: "Submodule 2 of 4 -- @susanbdev/state",
      lead: "Pinia-inspired reactive stores for React 18 and 19 with fine-grained Object.is selectors, cached getters, scoped SSR hydration, and indexed O(1) record collections.",
      children: [
        renderHeading("Key capabilities"),
        h(List, null,
          h(ListItem, null, "Zero boilerplate: declare state, getters, and actions in defineStore() and invoke the generated hook directly."),
          h(ListItem, null, "Fine-grained selector subscriptions: components re-render only when their selected slice changes by Object.is or custom equality."),
          h(ListItem, null, "Synchronous write batching: multiple mutations inside an action or $patch() notify subscribers once."),
          h(ListItem, null, "Per-request SSR isolation: createStoreScope() prevents cross-tenant leakage across concurrent server renders."),
          h(ListItem, null, "Indexed record stores: @susanbdev/state/records handles 50,000+ rows with 0.247 ms point lookups.")
        ),
        renderHeading("Quick example"),
        renderCodePanel("stores/fleet.ts", [
          'import { defineStore } from "@susanbdev/state";',
          "",
          'export const useFleetStore = defineStore("fleet", {',
          '  state: () => ({ healthy: 4, degraded: 1, region: "wnam" }),',
          "  getters: {",
          "    total: (state) => state.healthy + state.degraded,",
          "    healthRatio: (state) => state.healthy / (state.healthy + state.degraded)",
          "  },",
          "  actions: {",
          "    promoteRegion(next: string) {",
          "      this.region = next;",
          "      this.healthy += 1;",
          "    }",
          "  }",
          "});"
        ].join("\n")),
        renderHeading("Measured footprint"),
        renderDataGrid("Measured @susanbdev/state artifacts (live esbuild + gzip L9)", ["Entrypoint", "Raw", "Gzip (L9)", "Highlight"], [
          ["@susanbdev/state", "3,903 B", "1,776 B", "Zero deps; React peer only"],
          ["@susanbdev/state/records", "2,563 B", "1,143 B", "0.247 ms lookup at 50k records"]
        ]),
        h(Paragraph, null, link("../cookbook/state-reactive-store/", "Try the interactive Reactive Store cookbook recipe"))
      ]
    },
    {
      route: "state/store-definition/",
      title: "Store Definition",
      eyebrow: "@susanbdev/state -- Core API",
      lead: "Define typed stores with declarative state factories, immutable snapshots, shallow patches, and imperative store access outside React.",
      children: [
        renderHeading("Defining a store"),
        h(Paragraph, null, "Declare every top-level field in the state factory, including fields initialized to undefined. Top-level snapshots are frozen; nested values are treated as immutable references."),
        renderCodePanel("defineStore()", [
          'import { defineStore } from "@susanbdev/state";',
          "",
          'export const useSessionStore = defineStore("session", {',
          '  state: () => ({ operator: "ada", locked: false, revision: 1 }),',
          "  actions: {",
          "    lock() { this.locked = true; this.revision += 1; }",
          "  }",
          "});"
        ].join("\n")),
        renderHeading("Updating and resetting"),
        renderCodePanel("Imperative updates", [
          "const store = useSessionStore.getStore();",
          "const stop = store.$subscribe((snap) => console.log(snap.revision));",
          "store.$patch({ locked: true });",
          "store.$patch((draft) => { draft.revision += 5; });",
          "store.$reset();",
          "stop();"
        ].join("\n")),
        renderHeading("Nested & binary ownership"),
        h(Alert, { severity: "info" }, "Replace nested arrays or typed arrays via top-level assignment (e.g., this.items = [...this.items, next]) rather than mutating in place.")
      ]
    },
    {
      route: "state/getters-actions/",
      title: "Reactive Getters & Actions",
      eyebrow: "@susanbdev/state -- Reactivity",
      lead: "Memoize derived projections with pure getters and group multi-field mutations into single notification rounds with actions.",
      children: [
        renderHeading("Cached getters"),
        h(Paragraph, null, "Getters compute derived values lazily and cache results between state transitions so repeated selector reads avoid redundant allocations."),
        renderCodePanel("Derived getters", [
          'export const useQueueStore = defineStore("queue", {',
          '  state: () => ({ pending: 12, completed: 88 }),',
          "  getters: {",
          "    completionPct: (s) => Math.round((s.completed / (s.pending + s.completed)) * 100)",
          "  },",
          "  actions: {",
          "    finishBatch(n: number) {",
          "      this.pending = Math.max(0, this.pending - n);",
          "      this.completed += n;",
          "    }",
          "  }",
          "});"
        ].join("\n")),
        renderHeading("Synchronous action batching"),
        h(Paragraph, null, "All synchronous writes inside finishBatch() flush together as one atomic subscriber notification. Async writes after await flush separately unless grouped in $patch()."),
        renderHeading("Error handling"),
        h(Paragraph, null, "Writes performed before an action throws remain committed. If both an action and a synchronous subscriber throw, callers receive an AggregateError preserving the operation cause.")
      ]
    },
    {
      route: "state/selectors/",
      title: "Selector Granularity & Records",
      eyebrow: "@susanbdev/state -- High-Scale Subscriptions",
      lead: "Isolate component re-renders to the exact field or record ID that changed using Object.is selectors and @susanbdev/state/records.",
      children: [
        renderHeading("Fine-grained selectors"),
        renderCodePanel("Selective subscription", [
          "export function RegionPill() {",
          "  // Re-renders ONLY when store.region changes",
          "  const region = useFleetStore((s) => s.region);",
          '  return <Badge tone="info">{region}</Badge>;',
          "}"
        ].join("\n")),
        renderHeading("Indexed record stores (50k+ rows)"),
        h(Paragraph, null, "createRecordStore() indexes records by ID so updating 1 row out of 50,000 notifies only that single row subscriber without rebuilding the ID list."),
        renderCodePanel("@susanbdev/state/records", [
          'import { createRecordStore } from "@susanbdev/state/records";',
          "",
          "type Service = { id: string; status: string };",
          "export const services = createRecordStore<Service>();",
          'services.upsertMany([{ id: "api", status: "healthy" }]);',
          'services.replace("api", { id: "api", status: "degraded" });'
        ].join("\n"))
      ]
    },
    {
      route: "state/ssr-hydration/",
      title: "DevTools & SSR Hydration",
      eyebrow: "@susanbdev/state -- Server & Observability",
      lead: "Seed per-request store scopes during SSR for zero cross-tenant leakage and deterministic Suspense hydration.",
      children: [
        renderHeading("Request-scoped SSR stores"),
        renderCodePanel("Per-request scope", [
          'import { createStoreScope, type StoreScope } from "@susanbdev/state";',
          "",
          "export function seedRequestScope(region: string): StoreScope {",
          "  return createStoreScope((scope) => {",
          "    useFleetStore.getStore(scope).$patch({ region });",
          "  });",
          "}"
        ].join("\n")),
        renderHeading("DevTools subscription log"),
        h(Paragraph, null, "Attach store.$subscribe() inside development diagnostics or the Cookbook telemetry console to stream immutable snapshot transitions with zero proxy overhead.")
      ]
    },
    {
      route: "state/migration/",
      title: "Pinia & Zustand Migration",
      eyebrow: "@susanbdev/state -- Comparisons",
      lead: "Move existing Pinia (Vue) or Zustand (React) stores onto @susanbdev/state with minimal mechanical edits.",
      children: [
        renderHeading("API comparison matrix"),
        renderDataGrid("Feature comparison across Pinia, Zustand, and @susanbdev/state", ["Concept", "Pinia", "Zustand", "@susanbdev/state"], [
          ["Store definition", "defineStore(id, opts)", "create((set, get) => ...)", "defineStore(id, { state, getters, actions })"],
          ["Batch writes", "$patch(fn)", "set(partial)", "Action auto-batch + $patch()"],
          ["Selector default", "Vue proxy tracking", "Object.is selector", "Object.is + custom equal option"],
          ["SSR isolation", "createPinia() per req", "Manual Context provider", "createStoreScope() first-class"],
          ["50k record index", "Manual Map", "Manual Map / Immer", "@susanbdev/state/records built-in"]
        ]),
        renderHeading("Zustand to Vespoli State"),
        renderCodePanel("Migration snippet", [
          "// Before (Zustand): manual set() callbacks",
          "// const useStore = create((set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }));",
          "",
          "// After (@susanbdev/state): declarative Pinia ergonomics",
          'export const useStore = defineStore("counter", {',
          "  state: () => ({ n: 0 }),",
          "  actions: { inc() { this.n += 1; } }",
          "});"
        ].join("\n"))
      ]
    }
  ].map((p) => ({ ...p, toc: collectToc(p.children) }));
}

export function buildRouterPages() {
  return [
    {
      route: "router/",
      title: "File-System Router (@susanbdev/router)",
      eyebrow: "Submodule 3 of 4 -- @susanbdev/router",
      lead: "Next.js-style file-system routing architecture combining built-in asset fetch caching, predictive prefetching, and six deterministic navigation, transition, and animation lifecycle hooks.",
      children: [
        renderHeading("Router architecture"),
        h(Paragraph, null, "@susanbdev/router compiles your routes/ directory into a flat static match trie at build time, pairing every route node with its precomputed static CSS/JS chunk manifest from @susanbdev/compiler."),
        renderHeading("Six deterministic hooks"),
        renderDataGrid("Deterministic @susanbdev/router lifecycle hooks", ["Hook", "Phase", "Primary Responsibility"], [
          ["onNavigateStart", "Navigation", "Validate route guard, record mark, prime coalesced chunk fetch"],
          ["onTransitionStart", "View Transition", "Start native document.startViewTransition() aperture from origin trigger"],
          ["onAnimationStart", "Animation", "Bind CSS keyframe or @starting-style motion phase without JS timers"],
          ["onAnimationEnd", "Animation", "Release transient transition classes and commit final geometry"],
          ["onTransitionEnd", "View Transition", "Finalize top-layer / view-transition pseudo-element cleanup"],
          ["onNavigateEnd", "Navigation", "Restore focus target, emit paint/INP telemetry, commit history"]
        ]),
        renderHeading("Stack integration"),
        h(Alert, { severity: "info" }, "Runtime motion observation hooks integrate directly with @susanbdev/lifecycle (useMotion, usePaint, useOperation). Try the interactive Router Transition recipe in the Cookbook."),
        h(Paragraph, null, link("../cookbook/router-transition-hooks/", "Try the Animated Route Transitions cookbook recipe"))
      ]
    },
    {
      route: "router/fs-routing/",
      title: "FS Routing Conventions",
      eyebrow: "@susanbdev/router -- File System",
      lead: "Map file paths directly to URL patterns, nested layouts, dynamic segments, and static error boundaries.",
      children: [
        renderHeading("Directory conventions"),
        renderDataGrid("File-system route mapping", ["File Path", "Matched URL", "Behavior"], [
          ["routes/index.tsx", "/", "Root static/SSR route"],
          ["routes/deployments/index.tsx", "/deployments", "Index segment inside layout"],
          ["routes/deployments/[id].tsx", "/deployments/:id", "Dynamic param segment"],
          ["routes/docs/[...slug].tsx", "/docs/*", "Catch-all documentation tree"],
          ["routes/(ops)/layout.tsx", "(group layout)", "Shared chrome without URL segment"]
        ]),
        renderHeading("Typed route params"),
        renderCodePanel("routes/deployments/[id].tsx", [
          'import type { RouteLoaderArgs } from "@susanbdev/router";',
          "",
          "export async function load({ params, cache }: RouteLoaderArgs<{ id: string }>) {",
          "  return cache.fetchJson(`/api/deployments/${params.id}`, { ttlMs: 15_000 });",
          "}"
        ].join("\n"))
      ]
    },
    {
      route: "router/asset-cache/",
      title: "Asset Fetch Caching & Prefetch",
      eyebrow: "@susanbdev/router -- Zero-Waterfall Delivery",
      lead: "Eliminate duplicate fetches with in-memory + Cache API single-flight deduplication and hover/viewport chunk preloading.",
      children: [
        renderHeading("Prefetch triggers"),
        h(List, null,
          h(ListItem, null, "intent (default): prefetches route data + coalesced super-bundle on pointerenter or keyboard focus."),
          h(ListItem, null, "viewport: uses IntersectionObserver to warm above-the-fold links when idle."),
          h(ListItem, null, "none: defers loading until click while still deduplicating concurrent requests.")
        ),
        renderHeading("Single-flight asset cache"),
        renderCodePanel("Prefetch & cache policy", [
          'import { createRouter } from "@susanbdev/router";',
          "",
          "export const router = createRouter({",
          '  prefetch: "intent",',
          "  assetCache: { maxEntries: 64, coalesceStream: true, dedupeInFlight: true }",
          "});"
        ].join("\n")),
        h(Paragraph, null, link("../../cookbook/router-fs-prefetch/", "Try the FS Route Preloading & Asset Cache recipe"))
      ]
    },
    {
      route: "router/navigation-hooks/",
      title: "Navigation Hooks (onNavigateStart / End)",
      eyebrow: "@susanbdev/router -- Navigation Lifecycle",
      lead: "Intercept route changes deterministically before DOM swaps and finalize focus and telemetry cleanly afterward.",
      children: [
        renderHeading("Execution order"),
        h(Paragraph, null, "Every navigation fires onNavigateStart(ctx) before any transition or DOM commit, guaranteeing a single cancellable checkpoint for auth guards, unsaved-form checks, and performance marks."),
        renderHeading("Guarded navigation example"),
        renderCodePanel("onNavigateStart / onNavigateEnd", [
          "router.onNavigateStart((ctx) => {",
          "  performance.mark(`nav-start:${ctx.to}`);",
          '  if (ctx.to.startsWith("/admin") && !ctx.session.verified) return ctx.redirect("/login");',
          "});",
          "",
          "router.onNavigateEnd((ctx) => {",
          "  performance.measure(`nav:${ctx.to}`, `nav-start:${ctx.to}`);",
          '  document.getElementById("main")?.focus();',
          "});"
        ].join("\n"))
      ]
    },
    {
      route: "router/transitions/",
      title: "View Transition & Animation Hooks",
      eyebrow: "@susanbdev/router -- Motion & Continuity",
      lead: "Coordinate native View Transitions and CSS animations with zero spinner artifacts and automatic prefers-reduced-motion bypass.",
      children: [
        renderHeading("Transition & animation hooks"),
        renderCodePanel("Deterministic motion hooks", [
          "router.onTransitionStart((ctx) => {",
          "  ctx.root.dataset.transition = ctx.direction;",
          "});",
          "router.onAnimationStart((ctx) => {",
          "  ctx.telemetry.record(\"animation-start\", ctx.route);",
          "});",
          "router.onAnimationEnd((ctx) => {",
          "  ctx.telemetry.record(\"animation-end\", ctx.route);",
          "});",
          "router.onTransitionEnd((ctx) => {",
          "  delete ctx.root.dataset.transition;",
          "});"
        ].join("\n")),
        renderHeading("Reduced motion guarantee"),
        h(Paragraph, null, "When prefers-reduced-motion: reduce is active, @susanbdev/router completes onTransitionStart -> onTransitionEnd synchronously within 0ms without blocking keyboard focus.")
      ]
    }
  ].map((p) => ({ ...p, toc: collectToc(p.children) }));
}

export function buildCompilerPages() {
  return [
    {
      route: "compiler/",
      title: "Zero-Runtime Compiler (@susanbdev/compiler)",
      eyebrow: "Submodule 4 of 4 -- crates/compiler + @susanbdev/styled-compiler",
      lead: "Build-time CSS-in-JS to SCSS decomposition (0ms runtime CSS) paired with SSR/SSG output and coalesced stream-to-single-cache-hit bundling.",
      children: [
        renderHeading("Build pipeline"),
        h(List, null,
          h(ListItem, null, "AST Extraction (@susanbdev/styled-compiler): statically parses styled.* and css`` templates, erasing all runtime style generation."),
          h(ListItem, null, "SCSS & CSS Compilation (crates/compiler vui-compile): compiles modular !default SCSS partials and @layer rules in pure safe Rust (#![forbid(unsafe_code)])."),
          h(ListItem, null, "Manifest & Dependency Graph: emits dist/manifest.json and dist/asset-manifest.json with exact SHA-256 digests and ordered CSS dependencies."),
          h(ListItem, null, "Coalesced Stream Bundling: merges route-critical SCSS and JS chunks into one cacheable stream response for single-hit hydration.")
        ),
        renderHeading("Verified invariants"),
        renderDataGrid("Compiler guarantees verified on every CI run", ["Invariant", "Enforced Gate", "Measured Value"], [
          ["Runtime CSS generation", "scripts/check-package.ts", "0 B / 0 ms"],
          ["Inline style attributes", "VUI003 + verify-docs-site.mjs", "0 inline styles"],
          ["Vector/SVG assets", "VUI003 + repo-wide scan", "0 SVG tags/URIs"],
          ["Subset glyph font", "validateWoff2Binary()", "1,372 B (< 2 KB cap)"]
        ]),
        h(Paragraph, null, link("../cookbook/compiler-scss-inspector/", "Open the live CSS-in-JS to SCSS Decomposition Inspector"))
      ]
    },
    {
      route: "compiler/scss-decomposition/",
      title: "CSS-in-JS to SCSS Decomposition",
      eyebrow: "@susanbdev/compiler -- Static Extraction",
      lead: "Write ergonomic colocated styled templates in TypeScript and emit clean, consumer-overridable SCSS partials with zero JS style runtime.",
      children: [
        renderHeading("Input TSX to emitted SCSS"),
        renderCodePanel("Input (Button.tsx) -> Output (_button.scss + Button.js)", [
          "// Source TSX",
          "export const Button = styled.button<{ variant?: 'primary' | 'danger' }>`",
          "  padding: ${t.space[2]} ${t.space[4]};",
          "  ${p => p.variant === 'primary' && css`background: ${t.color.primary};`}",
          "`;",
          "",
          "// Emitted static SCSS partial (zero runtime JS CSS engine)",
          "$vui-button-padding: var(--vui-space-2) var(--vui-space-4) !default;",
          "@layer vui.components {",
          "  .vui-button { padding: $vui-button-padding; }",
          "  .vui-button--variant-primary { background: var(--vui-color-primary); }",
          "}"
        ].join("\n")),
        renderHeading("Compile-time VUI001-VUI009 audit"),
        h(Paragraph, null, "vui-compile audit rejects dynamic runtime CSS interpolations (VUI001), impure hooks inside UI primitives (VUI002), inline styles and SVG markup (VUI003), and non-ASCII bytes (VUI009).")
      ]
    },
    {
      route: "compiler/zero-runtime-css/",
      title: "Zero-Runtime CSS Pipeline",
      eyebrow: "@susanbdev/compiler -- Strict CSP",
      lead: "Deliver deterministic @layer CSS bundles compatible with style-src 'self' and zero insertRule or CSSStyleSheet mutations.",
      children: [
        renderHeading("@layer cascade order"),
        renderCodePanel("Deterministic cascade", [
          "@layer vui.reset, vui.tokens, vui.typography, vui.grid, vui.components, vui.transitions, vui.utilities;"
        ].join("\n")),
        renderHeading("Granular component CSS"),
        h(Paragraph, null, "Each primitive ships an independent dist/css/<Name>.css stylesheet (e.g., Button CSS is 548 B gzip; VirtualSpacer CSS is 221 B gzip) plus exact dependency resolution via resolveComponentStylesheets().")
      ]
    },
    {
      route: "compiler/ssr-ssg/",
      title: "SSG & SSR Output",
      eyebrow: "@susanbdev/compiler -- Edge & Static Rendering",
      lead: "Render identical semantic HTML for static site generation and Cloudflare workerd Edge SSR with zero hydration mismatches.",
      children: [
        renderHeading("Cloudflare workerd Edge SSR"),
        renderDataGrid("Retained workerd Edge SSR measurements (evidence/edge.json)", ["Metric", "Measured Value", "Notes"], [
          ["Cold TTFB", "38.993 ms", "Cloudflare workerd 1.20261202.1"],
          ["Warm TTFB median / p95", "5.031 ms / 13.229 ms", "15 warm requests cycling 4 themes"],
          ["Concurrent tenant isolation", "6 / 6 isolated", "private, no-store + Vary headers"],
          ["Inline style count", "0", "Strict style-src 'self' verified"]
        ]),
        renderHeading("Deterministic SSG provenance"),
        h(Paragraph, null, "build-static-docs.mjs builds the full documentation artifact twice and asserts identical SHA-256 provenance.json digests before passing verification.")
      ]
    },
    {
      route: "compiler/coalesced-bundling/",
      title: "Coalesced Stream-to-Cache Bundling",
      eyebrow: "@susanbdev/compiler -- 1 Cache Hit Hydration",
      lead: "Collapse fragmented CSS + JS chunk waterfalls into one aggressive prefetched, cacheable super-bundle for instant hydration from cache.",
      children: [
        renderHeading("Fragmented waterfall vs 1 cache hit"),
        renderDataGrid("Network request comparison on route navigation", ["Delivery Strategy", "HTTP Requests", "Cache Lookups", "Runtime CSS Cost"], [
          ["Traditional split chunks + CSS-in-JS", "8-14 sequential chunks", "8-14", "12-45 ms JS injection"],
          ["Vespoli Coalesced Super-Bundle", "1 streamed bundle", "1 cache hit", "0 ms static SCSS"]
        ]),
        renderHeading("Coalescing pipeline"),
        renderCodePanel("Coalesced chunk manifest", [
          "// Build emits one deterministic route super-bundle:",
          "//   [SCSS static layer] + [UI primitive ESM] + [State store] + [Router manifest]",
          "// Prefetch streams the payload into Cache Storage on hover:",
          "//   Result: 1 HTTP cache hit -> instant chunk hydration from cache."
        ].join("\n")),
        h(Paragraph, null, link("../../cookbook/compiler-stream-coalescing/", "Run the Streamed Chunk Coalescing interactive waterfall demo"))
      ]
    }
  ].map((p) => ({ ...p, toc: collectToc(p.children) }));
}

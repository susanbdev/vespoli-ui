// Ecosystem Overview and Submodule Documentation Pages: state, router, and compiler.
import { createElement as h } from "react";
import {
  Alert, Badge, Card, CodeBlock, HeaderCell, Heading, List, ListItem,
  Paragraph, Stack, Table, TableBody, TableCell, TableHead, TableRow
} from "../../../ui/dist/esm/index.js";
import { renderLocalLink as link } from "./page.mjs";
import { slugifyHeading } from "./navigation.mjs";
import { highlightCode } from "./highlight.mjs";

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

function renderCodePanel(label, source, lang) {
  return h("div", { className: "docs-code-card" },
    h("div", { className: "docs-code-head" },
      h("span", { className: "docs-pane-title" }, label),
      h("div", { className: "docs-action-group" },
        h("span", { className: "docs-sr-only docs-copy-status", role: "status", "aria-live": "polite" }),
        h("button", {
          type: "button",
          className: "docs-action-btn",
          "data-copy-text": source,
          "aria-label": `Copy ${label}`
        }, "Copy")
      )
    ),
    h(CodeBlock, null, h("code", null, ...highlightCode(source, lang))));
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

function formatBytes(n) {
  return `${Math.round(n).toLocaleString("en-US")} B`;
}

export function buildOverviewPage({ componentCount, buttonImports, stateBundles }) {
  const coreGzip = stateBundles?.core?.gzipBytes ?? 13659;
  const coreKiB = (coreGzip / 1024).toFixed(1);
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
        h("p", { className: "docs-pillar-desc" }, `Setup stores with direct mutations inside store actions, read-only snapshots outside, spreadable grouped state(), and O(1) auto-sorted list() in ${coreKiB} KiB gzip.`),
        link("state/", "Read State documentation")),
      h("article", { className: "docs-pillar-card" },
        h("span", { className: "docs-pillar-pkg" }, "@susanbdev/router"),
        h("p", { className: "docs-pillar-title" }, "Single Router & 6 Lifecycle Hooks"),
        h("p", { className: "docs-pillar-desc" }, "Unified createRouter() with native <a href> interception, remote asset pre-decoding, typed query codecs, optional App Router FS routing, and dual-mode SSG."),
        link("router/", "Read Router documentation")),
      h("article", { className: "docs-pillar-card" },
        h("span", { className: "docs-pillar-pkg" }, "@susanbdev/compiler"),
        h("p", { className: "docs-pillar-title" }, "Zero-Runtime SSR & SCSS Compiler"),
        h("p", { className: "docs-pillar-desc" }, "Build-time CSS-in-JS to SCSS decomposition (0ms runtime CSS) plus aggressive chunk prefetching coalesced into a single cacheable super-bundle."),
        link("compiler/", "Read Compiler documentation"))
    ),
    renderHeading("Quickstart"),
    h(Paragraph, null, "Compose stateless @susanbdev/ui primitives with @susanbdev/state setup stores and strict CSP. Define API requests and direct mutation functions inside the store while consumers receive strictly read-only auto-tracked snapshots."),
    renderCodePanel("App.tsx -- ui + state", [
      'import "@susanbdev/ui/styles.css";',
      'import { Button, Badge, Toolbar } from "@susanbdev/ui";',
      'import { defineStore, state, derived } from "@susanbdev/state";',
      "",
      'const useDeployStore = defineStore("deploy", () => {',
      '  const data = state({ count: 0, status: "ready" as const });',
      "  const label = derived(() => `Deploys: ${data.value.count}`);",
      "  function deploy() {",
      "    data.value.count += 1;",
      "  }",
      "  return { ...data, label, deploy };",
      "});",
      "",
      "export function DeployBar() {",
      "  const { label, deploy } = useDeployStore();",
      "  return (",
      "    <Toolbar>",
      '      <Badge tone="success">{label}</Badge>',
      '      <Button type="button" variant="primary" onClick={deploy}>Deploy</Button>',
      "    </Toolbar>",
      "  );",
      "}"
    ].join("\n"), "tsx"),
    renderHeading("Granular CSS imports"),
    h(Paragraph, null, "For minimal payloads, replace the aggregate stylesheet with the exact ordered dependency list generated by @susanbdev/compiler."),
    renderCodePanel("Button granular imports", buttonImports, "tsx"),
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

export function buildStatePages({ stateBundles } = {}) {
  const coreRaw = stateBundles?.core?.rawBytes ?? 44608;
  const coreGzip = stateBundles?.core?.gzipBytes ?? 13659;
  const recRaw = stateBundles?.records?.rawBytes ?? 2563;
  const recGzip = stateBundles?.records?.gzipBytes ?? 1143;

  return [
    {
      route: "state/",
      title: "Reactive State (@susanbdev/state)",
      eyebrow: "Submodule 2 of 4 -- @susanbdev/state",
      lead: "Pinia-style setup stores for React 18 and 19 with strict store-only direct mutations, spreadable grouped state(), keyed auto-sorted list(), O(1) per-row re-renders, and scoped SSR.",
      children: [
        renderHeading("Key capabilities"),
        h(List, null,
          h(ListItem, null, "Zero bootstrap ceremony: define state(), list(), derived(), API requests, and mutation functions inside defineStore() -- no lifecycle wrappers or forced refetch flags."),
          h(ListItem, null, "Strict mutation boundary: mutate nested objects, arrays, Map, Set, Date, and TypedArray directly inside store functions (copy-on-write immutability handled automatically); outside the store, snapshots are strictly read-only."),
          h(ListItem, null, "Individual OR grouped state(): declare single cells or throw everything into one state({ ... }) object -- keep it namespaced on return or spread { ...ui } flat into individually tracked top-level fields."),
          h(ListItem, null, "Keyed, auto-sorted list() (zero index juggling): call members.upsert(saved) on 200 OK to replace an existing item in-place in O(1) or binary-search insert/reposition it in exact sorted order -- zero splice, slice, or spread boilerplate."),
          h(ListItem, null, "Frame-perfect React updates: auto-tracked destructuring skips unrelated fields, and useStore((s) => s.members.byId(id)) automatically subscribes to that single ID in O(1).")
        ),
        renderHeading("Quick example"),
        renderCodePanel("stores/memberStore.ts", [
          'import { defineStore, state, list, derived } from "@susanbdev/state";',
          "",
          "export type Member = { id: string; name: string; zip: string; role: string };",
          "",
          'export const useMemberStore = defineStore("members", () => {',
          '  const ui = state({ loading: false, error: null as string | null, filter: "" });',
          "  const members = list<Member>([], {",
          "    sort: (a, b) => a.name.localeCompare(b.name)",
          "  });",
          "  const memberCount = derived(() => members.value.length);",
          "",
          "  // 0..N API requests live in the store -- initial load AND refetch use the same function",
          "  async function fetchMembers() {",
          "    ui.value.loading = true;",
          "    ui.value.error = null;",
          "    try {",
          '      const res = await fetch("/api/members");',
          "      members.set(await res.json());",
          "    } finally {",
          "      ui.value.loading = false;",
          "    }",
          "  }",
          "",
          "  // On 200 OK: O(1) in-place update OR exact sorted insert -- zero splice/slice/index juggling",
          "  async function saveMember(payload: Member) {",
          '    const res = await fetch("/api/members", { method: "POST", body: JSON.stringify(payload) });',
          "    if (res.ok) members.upsert(await res.json());",
          "  }",
          "",
          "  // Direct nested mutations live cleanly inside store mutation functions",
          "  function updateZip(id: string, zip: string) {",
          "    members.update(id, (draft) => { draft.zip = zip; });",
          "  }",
          "",
          "  return { ...ui, members, memberCount, fetchMembers, saveMember, updateZip };",
          "});"
        ].join("\n"), "tsx"),
        renderCodePanel("MemberDirectory.tsx -- frame-perfect O(1) row updates", [
          'import { useMemberStore } from "./stores/memberStore";',
          "",
          "function MemberRow({ id }: { id: string }) {",
          "  // Automatically subscribes ONLY to this row ID in O(1) (0 sibling re-renders)",
          "  const member = useMemberStore((s) => s.members.byId(id));",
          "  const { updateZip } = useMemberStore();",
          "  if (!member) return null;",
          '  return <li onClick={() => updateZip(id, "10001")}>{member.name} ({member.zip})</li>;',
          "}",
          "",
          "export function MemberDirectory() {",
          "  // Subscribes ONLY to order/membership -- in-place item edits cause 0 list re-renders",
          "  const ids = useMemberStore((s) => s.members.ids);",
          "  const { memberCount, fetchMembers } = useMemberStore();",
          "  return (",
          "    <section>",
          "      <button type=\"button\" onClick={fetchMembers}>Refresh ({memberCount})</button>",
          "      <ul>{ids.map((id) => <MemberRow key={id} id={id} />)}</ul>",
          "    </section>",
          "  );",
          "}"
        ].join("\n"), "tsx"),
        renderHeading("Measured footprint"),
        renderDataGrid("Measured @susanbdev/state artifacts (live esbuild + gzip L9)", ["Entrypoint", "Raw", "Gzip (L9)", "Highlight"], [
          ["@susanbdev/state", formatBytes(coreRaw), formatBytes(coreGzip), "Zero deps; CoW Proxy + spreadable state() + O(1) sorted list() + SSR"],
          ["@susanbdev/state/records", formatBytes(recRaw), formatBytes(recGzip), "0.247 ms lookup at 50k standalone records"]
        ]),
        h(Paragraph, null, link("../cookbook/state-reactive-store/", "Try the interactive Reactive Store cookbook recipe"))
      ]
    },
    {
      route: "state/store-definition/",
      title: "Store Definition",
      eyebrow: "@susanbdev/state -- Core API",
      lead: "Define stores with individual state() cells, grouped spreadable state({ ... }) objects, or keyed auto-sorted list() collections while enforcing strict mutations inside store functions.",
      children: [
        renderHeading("Individual OR grouped state()"),
        h(Paragraph, null, "Wrap values individually in state(), or group related fields in a single state({ ... }) object. Return the grouped object as a single namespaced key (return { ui }) or spread it flat (return { ...ui }) so each field becomes its own auto-tracked top-level store property."),
        renderCodePanel("Grouped state: spread flat OR keep namespaced", [
          'import { defineStore, state } from "@susanbdev/state";',
          "",
          "// Spread flat: consumers read `const { loading, filter } = useFilterStore()`",
          "export const useFilterStore = defineStore(() => {",
          '  const ui = state({ loading: false, filter: "", page: 1 });',
          "  function setFilter(next: string) {",
          "    ui.value.filter = next;",
          "    ui.value.page = 1;",
          "  }",
          "  return { ...ui, setFilter };",
          "});",
          "",
          "// Namespaced: consumers read `const { ui } = usePanelStore(); ui.filter`",
          'export const usePanelStore = defineStore("panel", () => {',
          '  const ui = state({ loading: false, filter: "" });',
          "  function clear() { ui.value.filter = \"\"; }",
          "  return { ui, clear };",
          "});"
        ].join("\n"), "tsx"),
        renderHeading("Keyed auto-sorted list()"),
        h(Paragraph, null, "For large arrays of nested objects updated by API responses, list() eliminates index juggling, findIndex, splice, slice, and manual spreading completely. On a 200 OK response, call members.upsert(saved) to replace an existing record in-place in O(1) or insert/reposition it in exact sorted order via O(log n) binary search."),
        renderCodePanel("Zero-boilerplate list() operations", [
          'import { defineStore, list } from "@susanbdev/state";',
          "",
          "type Member = { id: string; name: string; zip: string; meta: { role: string } };",
          "",
          'export const useMembers = defineStore("members", () => {',
          "  // key defaults to \"id\"; optional sort keeps order exact on every upsert/update",
          "  const members = list<Member>([], { sort: (a, b) => a.name.localeCompare(b.name) });",
          "",
          "  function loadAll(items: Member[]) { members.set(items); }",
          "  function onApiSaved(saved: Member) { members.upsert(saved); }",
          "  function patchZip(id: string, zip: string) { members.update(id, { zip }); }",
          "  function promote(id: string, role: string) {",
          "    members.update(id, (draft) => { draft.meta.role = role; });",
          "  }",
          "  function remove(id: string) { members.remove(id); }",
          "",
          "  return { members, loadAll, onApiSaved, patchZip, promote, remove };",
          "});"
        ].join("\n"), "tsx"),
        renderHeading("Strict mutation boundary & collections"),
        h(Paragraph, null, "Inside store functions, direct mutations on plain objects, arrays (push, splice, sort), Map, Set, Date, and TypedArray (including Node Buffers) clone strictly along the modified path so untouched siblings share identical references. Outside the store, every snapshot and list view is deeply read-only -- accidental writes from React components fail in TypeScript and throw TypeError at runtime."),
        renderCodePanel("Collections & binary data inside store mutations", [
          'import { defineStore, state, toRaw } from "@susanbdev/state";',
          "",
          'export const useTelemetry = defineStore("telemetry", () => {',
          '  const byNode = state(new Map<string, { score: number }>([["edge-1", { score: 99 }]]));',
          '  const tags = state(new Set<string>(["wnam"]));',
          "  const frame = state(new Uint8Array([1, 2, 3, 4]));",
          "",
          "  function record(nodeId: string, score: number, tag: string) {",
          "    byNode.value.get(nodeId)!.score = score;",
          "    tags.value.add(tag);",
          "    frame.value[0] = score;",
          "  }",
          "",
          "  return { byNode, tags, frame, record };",
          "});",
          "",
          "const telemetry = useTelemetry.getStore();",
          'telemetry.record("edge-1", 100, "weur");',
          "const rawBytes = toRaw(telemetry.frame);"
        ].join("\n"), "tsx"),
        renderHeading("Options stores & imperative API"),
        h(Paragraph, null, "Classic Pinia options syntax remains fully supported with copy-on-write nested writes inside actions, alongside $patch(), $reset(), and $subscribe()."),
        renderCodePanel("Options syntax + $patch / $reset / $subscribe", [
          'export const useCartStore = defineStore("cart", {',
          '  state: () => ({ items: [{ sku: "tea", qty: 1 }], locked: false }),',
          "  actions: {",
          "    bumpFirst() { this.items[0].qty += 1; }",
          "  }",
          "});",
          "",
          "const store = useCartStore.getStore();",
          "const stop = store.$subscribe((snap) => console.log(snap.items[0].qty));",
          "store.$patch((draft) => { draft.items[0].qty += 4; draft.locked = true; });",
          "store.$reset();",
          "stop();"
        ].join("\n"), "tsx")
      ]
    },
    {
      route: "state/getters-actions/",
      title: "Reactive Getters & Actions",
      eyebrow: "@susanbdev/state -- Reactivity",
      lead: "Memoize derived projections with derived() or getters, and batch multi-field direct mutations into a single atomic notification.",
      children: [
        renderHeading("Cached derived values"),
        h(Paragraph, null, "derived() in setup stores (and getters in options stores) read raw immutable snapshots lazily and cache results per commit, avoiding redundant allocations across renders."),
        renderCodePanel("Setup derived() & batched actions", [
          'import { defineStore, state, derived } from "@susanbdev/state";',
          "",
          'export const useQueueStore = defineStore("queue", () => {',
          "  const stats = state({ pending: 12, completed: 88 });",
          "  const completionPct = derived(() =>",
          "    Math.round((stats.value.completed / (stats.value.pending + stats.value.completed)) * 100)",
          "  );",
          "",
          "  function finishBatch(n: number) {",
          "    stats.value.pending = Math.max(0, stats.value.pending - n);",
          "    stats.value.completed += n;",
          "  }",
          "",
          "  return { ...stats, completionPct, finishBatch };",
          "});"
        ].join("\n"), "tsx"),
        renderHeading("Synchronous action batching"),
        h(Paragraph, null, "Every returned function from a setup store (and every method in options.actions) executes inside a synchronous batch: multiple direct writes and list.upsert() calls commit together as one structural-sharing snapshot and notify subscribers once. Async writes after await flush separately unless grouped in $patch()."),
        renderHeading("Error handling"),
        h(Paragraph, null, "Writes performed before an action throws remain committed. If both an action and a synchronous subscriber throw, callers receive an AggregateError preserving the operation cause.")
      ]
    },
    {
      route: "state/selectors/",
      title: "Selector Granularity & Records",
      eyebrow: "@susanbdev/state -- High-Scale Subscriptions",
      lead: "Deliver frame-perfect React re-renders automatically with auto-tracked destructuring, O(1) list.byId(id) / list.ids channels, explicit selectors, and @susanbdev/state/records.",
      children: [
        renderHeading("Auto-tracked destructuring (zero boilerplate)"),
        h(Paragraph, null, "Calling useMemberStore() with no selector returns a tracking proxy over the read-only snapshot that records only the fields and derived values read during render. Unrelated writes -- including actions-only components -- skip re-rendering automatically."),
        renderCodePanel("Auto-tracked component reads", [
          "export function MemberCountBadge() {",
          "  // Re-renders ONLY when memberCount changes; filter or zip updates cause 0 renders",
          "  const { memberCount } = useMemberStore();",
          '  return <Badge tone="info">{memberCount} members</Badge>;',
          "}"
        ].join("\n"), "tsx"),
        renderHeading("Automatic O(1) list subscriptions"),
        h(Paragraph, null, "Selecting s.members.byId(id) or s.members.ids automatically attaches to O(1) per-ID and order-only subscription channels without materializing the full array. Updating 1 row out of 10,000 notifies ONLY that single row component."),
        renderCodePanel("O(1) per-row and order-only selectors", [
          "export function MemberRow({ id }: { id: string }) {",
          "  const member = useMemberStore((s) => s.members.byId(id));",
          "  return <li>{member?.name} -- {member?.zip}</li>;",
          "}",
          "",
          "export function MemberOrder() {",
          "  // In-place item edits do NOT trigger a re-render here",
          "  const ids = useMemberStore((s) => s.members.ids);",
          "  return <ul>{ids.map((id) => <MemberRow key={id} id={id} />)}</ul>;",
          "}"
        ].join("\n"), "tsx"),
        renderHeading("Standalone record stores (@susanbdev/state/records)"),
        h(Paragraph, null, "For ultra-minimal standalone tables without a full store, @susanbdev/state/records provides a 1.1 KiB gzip indexed record store with 0.247 ms point lookups at 50k rows."),
        renderCodePanel("@susanbdev/state/records", [
          'import { createRecordStore } from "@susanbdev/state/records";',
          "",
          "type Service = { id: string; status: string };",
          "export const services = createRecordStore<Service>();",
          'services.upsertMany([{ id: "api", status: "healthy" }]);',
          'services.replace("api", { id: "api", status: "degraded" });'
        ].join("\n"), "tsx")
      ]
    },
    {
      route: "state/ssr-hydration/",
      title: "DevTools & SSR Hydration",
      eyebrow: "@susanbdev/state -- Server & Observability",
      lead: "Seed per-request store scopes during SSR for zero cross-tenant leakage, preload stores with your own async fetch functions, and hydrate deterministically.",
      children: [
        renderHeading("Request-scoped SSR stores"),
        renderCodePanel("Per-request scope during SSR", [
          'import { createStoreScope, type StoreScope } from "@susanbdev/state";',
          'import { useMemberStore, type Member } from "./stores/memberStore";',
          "",
          "export function seedRequestScope(initialMembers: Member[]): StoreScope {",
          "  return createStoreScope((scope) => {",
          "    useMemberStore.getStore(scope).loadAll(initialMembers);",
          "  });",
          "}"
        ].join("\n"), "tsx"),
        renderHeading("DevTools subscription log"),
        h(Paragraph, null, "Attach store.$subscribe() inside development diagnostics or the Cookbook telemetry console to stream immutable snapshot transitions cleanly.")
      ]
    },
    {
      route: "state/migration/",
      title: "Pinia & Zustand Migration",
      eyebrow: "@susanbdev/state -- Comparisons",
      lead: "Bring Vue Pinia setup ergonomics directly to React while eliminating Zustand + Immer boilerplate and manual array index juggling.",
      children: [
        renderHeading("API comparison matrix"),
        renderDataGrid("Feature comparison across Pinia, Zustand, and @susanbdev/state", ["Concept", "Pinia", "Zustand", "@susanbdev/state"], [
          ["Setup store", "defineStore(id, () => ...)", "N/A", "defineStore(id?, () => ...) + state() / list() / derived()"],
          ["Grouped state", "reactive({}) + storeToRefs", "Single object + manual set()", "state({ ... }) kept namespaced OR spread via { ...ui }"],
          ["Direct mutations", "Mutable reactive proxy", "Manual spread or Immer plugin", "Strict inside store actions (CoW Proxy, 0 deps); read-only outside"],
          ["Sorted large lists", "Manual findIndex / splice / sort", "Manual slice / spread / Immer", "list({ sort }) with O(1) upsert & O(1) per-ID React subscriptions"],
          ["Component tracking", "Vue reactive tracking", "Manual selector per field", "Auto-tracked destructuring + automatic O(1) list.byId(id)"],
          ["SSR isolation", "createPinia() per req", "Manual Context provider", "createStoreScope() first-class"]
        ]),
        renderHeading("Eliminating immutable array index juggling"),
        renderCodePanel("Before vs After", [
          "// Before (Zustand / Redux): index juggling, slice/spread, manual re-sort",
          "// set((s) => {",
          "//   const i = s.members.findIndex((m) => m.id === saved.id);",
          "//   const next = i >= 0 ? [...s.members.slice(0, i), saved, ...s.members.slice(i + 1)] : [...s.members, saved];",
          "//   return { members: next.sort((a, b) => a.name.localeCompare(b.name)) };",
          "// });",
          "",
          "// After (@susanbdev/state): 1 line, O(1) in-place or O(log n) exact sorted insert",
          "members.upsert(saved);"
        ].join("\n"), "tsx")
      ]
    }
  ].map((p) => ({ ...p, toc: collectToc(p.children) }));
}

export function buildRouterPages() {
  return [
    {
      route: "router/",
      title: "Single-Router Architecture (@susanbdev/router)",
      eyebrow: "Submodule 3 of 4 -- @susanbdev/router",
      lead: "One unified createRouter() API combining native <a href> interception, remote asset pre-decoding, typed query codecs, optional Next.js App Router FS routing, dual-mode SSG, and six deterministic lifecycle hooks.",
      children: [
        renderHeading("Router architecture"),
        h(Paragraph, null, "@susanbdev/router ships one single router: createRouter(). Internally it binds the native Navigation API when present, falls back seamlessly to delegated <a href> click + popstate + window.history on older browsers, and runs an in-memory stack during SSR/SSG -- with zero toHref rewrites and native @susanbdev/ui <Link href> compatibility."),
        renderHeading("Six deterministic hooks"),
        renderDataGrid("Deterministic @susanbdev/router lifecycle hooks", ["Hook", "Phase", "Primary Responsibility"], [
          ["onRouteTransitionStart", "Navigation", "Run sync/async route guards, abortable loader, and asset preloads; stamp data-vui-nav-state=\"loading\""],
          ["onPreAnimationTransitionStart", "Pre-Animation", "Decode hero images (img.decode()), bound document.fonts.load(), await stylesheets, set data-vui-transition"],
          ["onPreAnimationTransitionEnd", "Pre-Animation", "Finalize pre-snapshot preparation strictly before synchronous document.startViewTransition() commit"],
          ["onTransitionAnimationStart", "Animation", "Run when vt.ready resolves (skipped at 0ms when prefers-reduced-motion: reduce)"],
          ["onTransitionAnimationEnd", "Animation", "Release transient data-vui-* transition attributes and obsolete stylesheets on vt.finished"],
          ["onRouteTransitionEnd", "Navigation", "Restore WCAG focus and scroll position; guaranteed paired completion on abort or supersede"]
        ]),
        renderHeading("Escape hatches & stack integration"),
        h(Paragraph, null, "React components consume useRouter(selector?) and useHistory(selector?) inside provider-free client apps or fail-closed SSR <RouterScope> trees, while useRouteTransition({...}) subscribes cleanly to any subset of the six hooks."),
        h(Alert, { severity: "info" }, "Document View Transitions coordinate with @susanbdev/lifecycle via a shared transition-owner symbol so rapid clicks never leak transition state."),
        h(Paragraph, null, link("../cookbook/router-transition-hooks/", "Try the Animated Route Transitions cookbook recipe"))
      ]
    },
    {
      route: "router/fs-routing/",
      title: "FS Routing Conventions",
      eyebrow: "@susanbdev/router/fs -- File System",
      lead: "Optional Next.js App Router directory compiler mapping page.tsx leaves directly to URL patterns, nested layouts, templates, loading shimmers, error boundaries, and static types.",
      children: [
        renderHeading("Directory conventions"),
        renderDataGrid("File-system route mapping", ["File Path", "Matched URL", "Behavior"], [
          ["app/page.tsx", "/", "Root static/SSG route"],
          ["app/deployments/page.tsx", "/deployments", "Nested route leaf (index.tsx is ignored for safe colocation)"],
          ["app/deployments/[id]/page.tsx", "/deployments/:id", "Dynamic param segment"],
          ["app/docs/[...slug]/page.tsx", "/docs/*", "Required catch-all segment"],
          ["app/docs/[[...slug]]/page.tsx", "/docs/*?", "Optional catch-all segment"],
          ["app/(ops)/layout.tsx", "(group layout)", "Persistent shared chrome without URL segment"]
        ]),
        renderHeading("Typed route params & loaders"),
        renderCodePanel("app/deployments/[id]/page.tsx", [
          'import type { RouteLoadArgs } from "@susanbdev/router";',
          'import { buildHref } from "@susanbdev/router";',
          "",
          "export async function load({ params, fetchJson }: RouteLoadArgs) {",
          "  const href = buildHref(\"/api/deployments/[id]\", { id: params.id });",
          "  return fetchJson(href);",
          "}"
        ].join("\n"), "tsx")
      ]
    },
    {
      route: "router/asset-cache/",
      title: "Remote Asset Optimization & Prefetch",
      eyebrow: "@susanbdev/router/assets -- Zero-Waterfall Delivery",
      lead: "Eliminate duplicate fetches and View Transition image/font flash with L1 single-flight LRU, L2 JSON/HTML Cache Storage, bounded pre-animation decoding, and network-aware prefetching.",
      children: [
        renderHeading("Prefetch triggers"),
        h(List, null,
          h(ListItem, null, "intent (default): prefetches route data, remote asset hints, and modules on hover/focus after a 65ms dwell debounce."),
          h(ListItem, null, "viewport: uses IntersectionObserver to warm visible <a href> targets when idle."),
          h(ListItem, null, "none: defers loading until click while honoring Save-Data and 2g throttling.")
        ),
        renderHeading("Single-flight asset cache & pre-decode"),
        renderCodePanel("Asset cache & router setup", [
          'import { createRouter } from "@susanbdev/router";',
          "",
          "export const router = createRouter({",
          '  prefetch: "intent",',
          "  preAnimationTimeoutMs: 150,",
          "  assetCache: { maxEntries: 64, useCacheStorage: true, dedupeInFlight: true }",
          "});"
        ].join("\n"), "tsx"),
        h(Paragraph, null, link("../../cookbook/router-fs-prefetch/", "Try the FS Route Preloading & Asset Cache recipe"))
      ]
    },
    {
      route: "router/navigation-hooks/",
      title: "Navigation Hooks & Escape Hatches",
      eyebrow: "@susanbdev/router -- Navigation & Query State",
      lead: "Intercept route changes deterministically with onRouteTransitionStart / onRouteTransitionEnd, typed q.* query codecs, useRouter, and useHistory.",
      children: [
        renderHeading("Execution order"),
        h(Paragraph, null, "Synchronous blockers execute before NavigateEvent.intercept() so cancellations cause zero URL flicker, while onRouteTransitionStart hooks run inside the intercepted transition with history rollback on cancel, error, or redirect. Every fired Start hook is guaranteed its matching End hook across abort, redirect, and supersede paths."),
        renderHeading("Guarded navigation & query codecs"),
        renderCodePanel("onRouteTransitionStart / onRouteTransitionEnd + query", [
          'import { q } from "@susanbdev/router/query";',
          'import { useQuery, useRouter, useHistory } from "@susanbdev/router/react";',
          "",
          "router.onRouteTransitionStart((ctx) => {",
          "  if (ctx.to.pathname.startsWith(\"/admin\") && !sessionVerified) {",
          "    ctx.redirect(\"/login\");",
          "  }",
          "});",
          "",
          "router.onRouteTransitionEnd((ctx) => {",
          "  if (ctx.outcome === \"completed\") telemetry.record(ctx.to.pathname, ctx.durationMs);",
          "});",
          "",
          "const FilterQuery = { page: q.integer().min(1).default(1) };"
        ].join("\n"), "tsx")
      ]
    },
    {
      route: "router/transitions/",
      title: "Pre-Animation & View Transition Hooks",
      eyebrow: "@susanbdev/router -- Motion & Continuity",
      lead: "Coordinate pre-animation asset readiness, synchronous View Transition DOM commits, and reduced-motion bypass with zero inline styles and zero spinner artifacts.",
      children: [
        renderHeading("Pre-animation & animation hooks"),
        renderCodePanel("Deterministic motion & asset decode hooks", [
          "router.onPreAnimationTransitionStart((ctx) => {",
          "  ctx.root?.setAttribute(\"data-direction\", ctx.direction);",
          "});",
          "router.onPreAnimationTransitionEnd((ctx) => {",
          "  // Always completes strictly before document.startViewTransition()",
          "});",
          "router.onTransitionAnimationStart((ctx) => {",
          "  telemetry.mark(\"vt-ready\", ctx.navigationId);",
          "});",
          "router.onTransitionAnimationEnd((ctx) => {",
          "  ctx.root?.removeAttribute(\"data-direction\");",
          "});"
        ].join("\n"), "tsx"),
        renderHeading("Reduced motion guarantee"),
        h(Paragraph, null, "When prefers-reduced-motion: reduce is active, @susanbdev/router commits DOM updates synchronously right after onPreAnimationTransitionEnd and skips animation hooks cleanly while reporting animationOutcome: \"reduced-motion\".")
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
        renderCodePanel("Input: Button.tsx", [
          "// Source TSX",
          "export const Button = styled.button<{ variant?: 'primary' | 'danger' }>`",
          "  padding: ${t.space[2]} ${t.space[4]};",
          "  ${p => p.variant === 'primary' && css`background: ${t.color.primary};`}",
          "`;"
        ].join("\n"), "tsx"),
        renderCodePanel("Output: _button.scss (0ms runtime CSS)", [
          "// Emitted static SCSS partial (zero runtime JS CSS engine)",
          "$vui-button-padding: var(--vui-space-2) var(--vui-space-4) !default;",
          "@layer vui.components {",
          "  .vui-button { padding: $vui-button-padding; }",
          "  .vui-button--variant-primary { background: var(--vui-color-primary); }",
          "}"
        ].join("\n"), "scss"),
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
        ].join("\n"), "scss"),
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
        ].join("\n"), "tsx"),
        h(Paragraph, null, link("../../cookbook/compiler-stream-coalescing/", "Run the Streamed Chunk Coalescing interactive waterfall demo"))
      ]
    }
  ].map((p) => ({ ...p, toc: collectToc(p.children) }));
}

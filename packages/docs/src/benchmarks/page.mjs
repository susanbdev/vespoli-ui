import { createElement as h } from "react";
import { renderLocalLink, renderPage } from "../site/page.mjs";
import {
  Button, Card, Field, HeaderCell, Heading, Label, Link, Paragraph, Select,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, Toolbar
} from "../../../ui/dist/esm/index.js";
import { FrameworkComparison } from "./framework.mjs";
import { evidenceUrl, relativeEvidenceUrl, snapshotRevision } from "./report.mjs";
import { buildSubmoduleBenchmarks, RACE_SCALES, RACE_TARGETS } from "./submodule-data.mjs";

const numberFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const formatBytes = (value) => value === undefined ? null : `${numberFormatter.format(value)} B`;
const formatMs = (value) => value === undefined ? null : `${numberFormatter.format(value)} ms`;
const formatCpu = (row, key) => row[key] ? `${formatMs(row[key].medianMs)} / ${formatMs(row[key].p95Ms)}` : null;
const scopeLabels = new Map([
  ["vespoli-ui", "Vespoli UI"], ["raw-html-css", "Raw HTML + CSS"], ["mui", "Material UI"],
  ["antd", "Ant Design"], ["bootstrap", "Bootstrap"], ["radix-ui", "Radix Primitives"],
  ["vanilla-extract", "Static class model"], ["stylex", "StyleX"]
]);

function computeBarPercent(metric) {
  if (!metric.comparative || !Number.isFinite(metric.vespoliValue)) return null;
  if (!metric.lowerIsBetter) {
    return Math.max(0, Math.min(100, Math.round(metric.vespoliValue)));
  }
  const denom = Math.max(metric.peerValue ?? 0, metric.vespoliValue);
  if (denom <= 0 || metric.vespoliValue <= 0) return 0;
  return Math.max(2, Math.min(100, Math.round((metric.vespoliValue / denom) * 100)));
}

function computePeerBarPercent(metric) {
  if (!metric.comparative || !Number.isFinite(metric.peerValue)) return null;
  if (!metric.lowerIsBetter) {
    return Math.max(0, Math.min(100, Math.round(metric.peerValue)));
  }
  const denom = Math.max(metric.peerValue, metric.vespoliValue ?? 0);
  if (denom <= 0 || metric.peerValue <= 0) return 0;
  return Math.max(2, Math.min(100, Math.round((metric.peerValue / denom) * 100)));
}

const PROSE_COLUMNS = new Set(["SHA-256", "Workload", "Method"]);

function DataTable({ caption, columns, rows, highlightVespoli = true }) {
  return h("div", { className: "benchmark-scroll", tabIndex: 0, role: "region", "aria-label": caption },
    h(Table, null,
      h("caption", { className: "benchmark-caption" }, caption),
      h(TableHead, null, h(TableRow, null, ...columns.map((label) =>
        h(HeaderCell, { key: label, scope: "col" }, label)))),
      h(TableBody, null, ...rows.map(([label, ...cells]) => {
        const isVespoli = highlightVespoli && typeof label === "string" && /^Vespoli/i.test(label);
        return h(TableRow, { key: label, className: isVespoli ? "bench-row-vespoli" : undefined },
          h(HeaderCell, { scope: "row" }, label),
          ...cells.map((value, i) => {
            const colName = columns[i + 1];
            const cellClass = PROSE_COLUMNS.has(colName) ? "bench-text-cell" : "bench-num";
            return h(TableCell, { key: colName, className: cellClass }, value ?? "No result");
          }));
      }))
    )
  );
}

function Section({ id, title, children }) {
  return h(Card, { id }, h(Stack, { gap: 3 }, h(Heading, { level: 2, id: `${id}-heading` }, title), children));
}

function HeroSummary({ heroMetrics, totalCount }) {
  return h(Section, { id: "bench-hero", title: `${heroMetrics.length}-Metric Hero Summary (${totalCount} Total Ecosystem Metrics)` },
    h(Toolbar, { gap: 2 },
      h("button", {
        type: "button",
        id: "bench-hero-race-btn",
        className: "bench-test-btn",
        "data-run-section": "ui",
        "data-race-target": "datatable",
        "data-race-scale": "1000"
      }, "Run Live Race"),
      h("button", {
        type: "button",
        id: "bench-expand-all",
        className: "docs-action-btn",
        "aria-pressed": "false",
        "aria-controls": "bench-panel-ui bench-panel-state bench-panel-router bench-panel-compiler",
        "data-total-metrics": String(totalCount)
      }, `Expand All ${totalCount} Metrics`)
    ),
    h("div", { className: "bench-hero-grid" },
      ...heroMetrics.map((metric) => {
        const pct = computeBarPercent(metric);
        return h("article", { key: metric.id, className: "bench-hero-tile bench-hero-tile--vespoli" },
          h("div", { className: "docs-card-head" },
            h("span", { className: "docs-pillar-pkg" }, `@susanbdev/${metric.submodule}`),
            h("span", { className: "bench-speedup" }, metric.speedup)),
          h("h3", { className: "bench-hero-name" }, metric.name),
          h("span", { className: "bench-hero-val" }, metric.vespoliDisplay),
          pct !== null && h("progress", {
            className: "bench-bar bench-bar--vespoli",
            max: 100,
            value: pct,
            "aria-hidden": "true"
          }),
          h("span", { className: "bench-hero-sub" }, metric.peerLabel),
          h("div", { className: "docs-card-head" },
            h("span", { className: "bench-provenance" }, metric.provenance),
            h("button", {
              type: "button",
              className: "bench-test-btn",
              "aria-label": `Test live: ${metric.name}`,
              "data-test-live": metric.id,
              "data-race-submodule": metric.submodule,
              "data-race-target": metric.raceTarget,
              "data-race-scale": String(metric.defaultScale),
              "data-race-label": metric.name
            }, "Test Live"))
        );
      })
    )
  );
}

function SubmoduleArena({ submodules, totalCount }) {
  return h(Section, { id: "submodule-benchmarks", title: "Submodule Benchmarks (ui, state, router, compiler)" },
    h(Paragraph, null, `Switch between all four Vespoli submodules or expand all ${totalCount} metrics at once. Verified repository measurements are clearly separated from deferred architectural specs. Clicking Test Live runs 4 sequential same-origin swim-lane micro-benchmarks in your browser; see V1 qualification below for retained real-package Chromium trials.`),
    h("div", { className: "bench-tabs", role: "tablist", "aria-label": "Vespoli submodule benchmarks" },
      ...submodules.map((sub, idx) =>
        h("button", {
          key: sub.id,
          type: "button",
          role: "tab",
          id: `bench-tab-${sub.id}`,
          className: "bench-tab-btn",
          tabIndex: idx === 0 ? 0 : -1,
          "aria-selected": String(idx === 0),
          "aria-controls": `bench-panel-${sub.id}`,
          "data-bench-tab": sub.id
        }, sub.shortLabel)
      )
    ),
    h("p", { id: "bench-tab-status", className: "docs-sr-only", role: "status", "aria-live": "polite" }),
    ...submodules.map((sub, idx) =>
      h("div", {
        key: sub.id,
        id: `bench-panel-${sub.id}`,
        className: "bench-panel",
        role: "tabpanel",
        "aria-labelledby": `bench-tab-${sub.id}`,
        hidden: idx !== 0,
        "data-bench-panel": sub.id
      },
      h(Stack, { gap: 3 },
        h("div", { className: "docs-card-head" },
          h(Paragraph, { muted: true }, sub.competitors),
          h("button", {
            type: "button",
            className: "bench-test-btn",
            "data-run-section": sub.id,
            "data-race-target": sub.defaultTarget,
            "data-race-scale": "1000"
          }, `Run Live ${sub.id} Race`)
        ),
        h("div", { className: "benchmark-scroll", tabIndex: 0, role: "region", "aria-label": `${sub.label} metrics` },
          h(Table, { className: "bench-matrix-table" },
            h("caption", { className: "benchmark-caption" }, `${sub.label} (${sub.metrics.length} metrics of ${totalCount} total)`),
            h("colgroup", null,
              h("col", { className: "bench-col-metric" }),
              h("col", { className: "bench-col-vespoli" }),
              h("col", { className: "bench-col-peers" }),
              h("col", { className: "bench-col-summary" }),
              h("col", { className: "bench-col-basis" }),
              h("col", { className: "bench-col-action" })
            ),
            h(TableHead, null, h(TableRow, null,
              h(HeaderCell, { scope: "col" }, "Metric"),
              h(HeaderCell, { scope: "col" }, "Vespoli"),
              h(HeaderCell, { scope: "col" }, "Measured Peers / Scope"),
              h(HeaderCell, { scope: "col" }, "Summary"),
              h(HeaderCell, { scope: "col" }, "Basis"),
              h(HeaderCell, { scope: "col" }, "Live Race")
            )),
            h(TableBody, null, ...sub.metrics.map((metric) => {
              const pct = computeBarPercent(metric);
              const peerPct = computePeerBarPercent(metric);
              return h(TableRow, {
                key: metric.id,
                className: "bench-row-vespoli",
                "data-metric-row": metric.id
              },
              h(HeaderCell, { scope: "row" }, metric.name),
              h(TableCell, { className: "bench-val-cell" },
                h("div", { className: "bench-metric-cell" },
                  h("span", null, metric.vespoliDisplay),
                  pct !== null && h("progress", {
                    className: "bench-bar bench-bar--vespoli",
                    max: 100,
                    value: pct,
                    "aria-hidden": "true"
                  })
                )
              ),
              h(TableCell, { className: "bench-peer-cell" },
                h("div", { className: "bench-metric-cell" },
                  h("span", null, metric.peerLabel),
                  peerPct !== null && h("progress", {
                    className: "bench-bar",
                    max: 100,
                    value: peerPct,
                    "aria-hidden": "true"
                  })
                )
              ),
              h(TableCell, { className: "bench-summary-cell" }, h("span", { className: "bench-speedup" }, metric.speedup)),
              h(TableCell, { className: "bench-basis-cell" }, h("span", { className: "bench-provenance" }, metric.provenance)),
              h(TableCell, { className: "bench-action-cell" },
                h("button", {
                  type: "button",
                  className: "bench-test-btn",
                  "aria-label": `Test live: ${metric.name}`,
                  "data-test-live": metric.id,
                  "data-race-submodule": sub.id,
                  "data-race-target": metric.raceTarget,
                  "data-race-scale": String(metric.defaultScale),
                  "data-race-label": metric.name
                }, "Test Live"))
              );
            }))
          )
        )
      ))
    ),

    // Live Race Arena host (strictly 0 iframes on static load; iframes created dynamically on Test Live click)
    h("section", {
      id: "bench-race-arena",
      className: "bench-arena",
      hidden: true,
      "aria-labelledby": "race-arena-title"
    },
    h("div", { className: "docs-card-head" },
      h("h3", { id: "race-arena-title", className: "bench-arena-title", tabIndex: -1 }, "Live Browser Race Arena"),
      h("button", { type: "button", id: "race-close-btn", className: "docs-action-btn" }, "Close Arena")
    ),
    h(Paragraph, { muted: true, className: "bench-arena-note" }, "Architectural micro-benchmarks (not bundled vendor packages; see V1 qualification below for real-package Chromium trials) comparing static CSS vs runtime CSS hashing, O(1) slice dispatch vs linear scan, static route trie vs regex scan, and coalesced bundle lookup vs split manifests across 4 sequential same-origin swim-lane frames."),
    h("div", { className: "bench-arena-controls" },
      h(Field, null,
        h(Label, { htmlFor: "race-target" }, "Target"),
        h(Select, { id: "race-target", compact: true },
          ...RACE_TARGETS.map((t) => h("option", { key: t.id, value: t.id }, t.label)))),
      h(Field, null,
        h(Label, { htmlFor: "race-scale" }, "Scale Multiplier"),
        h(Select, { id: "race-scale", compact: true, defaultValue: "1000" },
          ...RACE_SCALES.map((n) => h("option", { key: n, value: String(n) }, n.toLocaleString("en-US"))))),
      h(Button, { type: "button", variant: "primary", compact: true, id: "race-run-btn" }, "Run Fresh Race")
    ),
    h("p", { id: "race-arena-status", className: "docs-filter-count", role: "status", "aria-live": "polite" },
      "Ready to execute 4 same-origin swim-lane frames with performance.mark() and rAF paint confirmation."),
    h("div", { id: "race-lanes-host", className: "bench-lane-stack" }))
  );
}

function Qualification({ record }) {
  const { report, revision } = record;
  const { nodeVersion, reactVersion, bundler, cpuModel } = report.environment;
  return h(Section, { id: "qualification", title: "V1 qualification / 200 services" },
    h(Paragraph, null, "The same server-rendered table has 200 names, IDs and status buttons. Hydration keeps the original button. A click activates the first paused service while another row stays unchanged."),
    h(DataTable, {
      caption: "Retained run at " + revision.slice(0, 12) + ". Times show median / p95 in milliseconds.",
      columns: ["Implementation", "Button gzip", "Server render", "First contentful paint", "Hydration", "Click update"],
      rows: report.browserTrials.map((row) => {
        const item = report.competitors.find((candidate) => candidate.id === row.id);
        const label = scopeLabels.get(row.id) ?? item?.label ?? row.id;
        return [
          item?.version ? `${label} ${item.version}` : label,
          formatBytes(item?.singleButton?.totalGzipBytes),
          item ? formatCpu(item, "ssrRender200Rows") : null,
          formatCpu(row, "paint"),
          formatCpu(row, "hydration"),
          formatCpu(row, "update")
        ];
      })
    }),
    h(Paragraph, null, "Server rendering used five warmups and 30 samples. Chromium used four warmup rounds, then 20 fresh documents per library in rotating order. The median averages the center pair. The p95 uses nearest rank."),
    h(Paragraph, null, "Button size sums JavaScript and CSS at gzip level 9, including all six VUI foundations and excluding React peers. The larger showcase fixtures differ and are excluded here."),
    h(Paragraph, null, "In-memory responses exclude network latency. Hydration and click timing end at the layout effect, before display. This local run cannot establish field INP, hosted edge latency or performance on other machines."),
    h(Paragraph, null, [report.timestamp, nodeVersion, "React " + reactVersion, bundler, "Chromium " + report.chromium, cpuModel].join(" / ")),
    h(Paragraph, null, renderLocalLink("qualification.json", "Download the retained results and browser samples", { download: true }),
      " / ", h(Link, { href: "https://github.com/susanbdev/vespoli-ui/tree/" + revision + "/bench/competitive" }, "View the exact benchmark source")));
}

function Competition({ report, historical }) {
  const comparable = report.competitors.filter((row) => row.workloadParity === "equivalent-component-workload");
  const contexts = report.competitors.filter((row) => row.workloadParity !== "equivalent-component-workload");
  const getTotalGzip = (row) => row.totalGzipBytes;
  const getTotalBrotli = (row) => row.jsBrotliBytes + row.cssBrotliBytes;
  return h(Section, { id: "libraries", title: "Component library comparison" },
    h(Paragraph, null, `${report.environment.nodeVersion}, React ${report.environment.reactVersion}, ${report.environment.bundler}, ${report.environment.cpuModel}. Recorded ${report.timestamp}. React peers are externalized. SSR uses 30 measured iterations after five warmups.`),
    h(DataTable, {
      caption: historical ? "Historical fixtures with varying markup and control options." :
        "Matched button and 200-row server render. Surface sizes illustrate different feature sets.",
      columns: ["Library", "Version", "Button total gzip", "Button JS / CSS gzip", "Button Brotli",
        "Surface total gzip", "Surface JS / CSS gzip", "Surface Brotli", "Style engine gzip", "SSR median / p95"],
      rows: comparable.map((row) => [scopeLabels.get(row.id) ?? row.label, row.version,
        formatBytes(getTotalGzip(row.singleButton)), `${formatBytes(row.singleButton.jsGzipBytes)} / ${formatBytes(row.singleButton.cssGzipBytes)}`,
        formatBytes(getTotalBrotli(row.singleButton)), formatBytes(getTotalGzip(row.multiSurface)),
        `${formatBytes(row.multiSurface.jsGzipBytes)} / ${formatBytes(row.multiSurface.cssGzipBytes)}`,
        formatBytes(getTotalBrotli(row.multiSurface)), formatBytes(row.singleButton.runtimeStyleEngineGzipBytes), formatCpu(row, "ssrRender200Rows")])
    }),
    h(DataTable, {
      caption: "Other measured workloads. Compare within the scope shown.",
      columns: ["Library", "Version", "Workload", "Control gzip", "Surface gzip", "Full CSS gzip", "SSR median / p95"],
      rows: contexts.map((row) => [scopeLabels.get(row.id) ?? row.label, row.version, row.workloadDisclosure,
        formatBytes(getTotalGzip(row.singleButton)), formatBytes(getTotalGzip(row.multiSurface)), formatBytes(row.fullAggregateCssGzipBytes),
        formatCpu(row, "ssrRender200Rows")])
    }),
    h(Paragraph, null, `Full VUI stylesheet measured ${formatBytes(comparable.find((row) => row.id === "vespoli-ui")?.fullAggregateCssGzipBytes)} gzip in this run. This is a different measurement from a component's granular CSS.`),
    h(Paragraph, null, historical ? h(Link, { href: evidenceUrl }, "Retained benchmark evidence") :
      "This report was generated on the displayed source revision and matches the compiled asset fingerprint.")
  );
}

function RuntimeEvidence({ model }) {
  const { competitive, browser, edge, agentDx } = model;
  return h(Section, { id: "runtime", title: "Browser, SSR, and runtime evidence" },
    competitive.browserTrials && h(DataTable, {
      caption: `Chromium ${competitive.chromium}. 200 rows, 20 measured navigations per library, median / p95.`,
      columns: ["Fixture", "First contentful paint", "Hydration to commit", "Click handler to commit"],
      rows: competitive.browserTrials.map((row) =>
        [scopeLabels.get(row.id) ?? row.id, formatCpu(row, "paint"), formatCpu(row, "hydration"), formatCpu(row, "update")])
    }),
    competitive.browserTrials && h(Paragraph, null,
      "Local responses in memory. Each button updates one service. Handler time excludes input delay and subsequent paint. Vespoli CSS includes all six foundations."),
    h(DataTable, {
      caption: "Synthetic DOM reconciliation. No browser layout or paint.",
      columns: ["Fixture", "100-row mount median / p95", "One-row update median / p95"],
      rows: competitive.competitors.filter((row) => row.domMount100Rows).map((row) =>
        [scopeLabels.get(row.id) ?? row.label, formatCpu(row, "domMount100Rows"), formatCpu(row, "domSingleRowUpdate")])
    }),
    h(DataTable, {
      caption: "VUI browser and edge evidence from the retained V1 snapshot.",
      columns: ["Measurement", "Observed value", "Method"],
      rows: [
        ["First contentful paint", browser.paintMetricSample.replace("fcp:", "").replace("ms", " ms"), "One recorded sample"],
        ["Accessibility violations", browser.axeViolations, "axe-core across five themes"],
        ["CSP violations", browser.cspViolations, "Strict CSP browser suite"],
        ["Hydration errors", browser.hydrationErrors, "Chromium, Firefox, and WebKit matrix"],
        ["Cold TTFB", formatMs(edge.coldTtfbMs), edge.runtime],
        ["Warm TTFB median / p95", `${formatMs(edge.medianWarmTtfbMs)} / ${formatMs(edge.p95WarmTtfbMs)}`, "Local loopback workerd"],
        ["Warm total median", formatMs(edge.medianWarmTotalMs), "Local loopback workerd"],
        ["Worker bundle", formatBytes(edge.workerBundleBytes), "Compiled worker bytes"],
        ["RSS delta", formatBytes(edge.rssDeltaBytes), "Process RSS in the retained run"],
        ["Concurrent tenants isolated", edge.concurrentTenantsIsolated, "Request-isolation fixture"],
        ["Inline styles", edge.inlineStylesCount, "SSR output inspection"],
        ["Agent DX fixtures", agentDx.referencePassRate, "Offline deterministic fixture suite"]
      ]
    }),
    h(Paragraph, null, "The earlier V1 snapshot below the browser trials has no peer browser, field INP, hosted TTFB or canvas cadence comparison."),
    h(Paragraph, null, h(Link, { href: evidenceUrl }, `Browser and edge run evidence / ${snapshotRevision.slice(0, 12)}`))
  );
}

function ConsumerEvidence({ record }) {
  if (!record) return null;
  const assets = new Map(record.assets.map((asset) => [asset.id, asset]));
  return h(Section, { id: "consumer", title: "Consumer bundle costs" },
    h(Paragraph, null, `Exact revision ${record.revision}. Lockfile toolchain and bundler settings are in the evidence record. Sizes use one build per workload.`),
    h(DataTable, {
      caption: "Aggregate and representative consumer workloads",
      columns: ["Asset", "Raw", "Gzip"],
      rows: record.assets.filter(({ id }) => /^(aggregate:|consumer:(button|table):)/.test(id))
        .map(({ id, bytes: raw, gzipBytes }) => [id, formatBytes(raw), formatBytes(gzipBytes)])
    }),
    h(DataTable, {
      caption: "Component costs and added gzip bytes against the recorded workload",
      columns: ["Component", "Standalone JS gzip", "Standalone CSS gzip", "JS delta", "CSS delta"],
      rows: record.components.map((name) => {
        const formatDelta = (kind) => {
          const asset = assets.get(`consumer:marginal:${name}:${kind}`);
          const baseline = assets.get(asset?.consumerBaselineId);
          return asset && baseline ? formatBytes(asset.gzipBytes - baseline.gzipBytes) : undefined;
        };
        return [name, formatBytes(assets.get(`component:${name}:js`)?.gzipBytes),
          formatBytes(assets.get(`component:${name}:css`)?.gzipBytes), formatDelta("js"), formatDelta("css")];
      })
    }),
    renderLocalLink("evidence.json", "Download measurement evidence", { download: true }));
}

export function renderBenchmarks(model) {
  const revision = model.checkout.revision;
  const status = !revision ? "Source revision unavailable in this exported build"
    : `${revision.slice(0, 12)}${model.checkout.clean ? "" : " / modified benchmark inputs"}`;
  const historical = !model.fresh;
  const { submodules, allMetrics, heroMetrics } = buildSubmoduleBenchmarks(model);
  const coverage = [
    "shadcn/ui, Chakra UI, Mantine, React Aria Components, Headless UI, Fluent UI, Carbon, Spectrum, Primer, PrimeReact, MUI Joy",
    "PrimeVue, Vuetify, Quasar, PrimeNG, Angular Material, Web Awesome, Bootstrap JS",
    "Tailwind CSS, daisyUI, Foundation, AG Grid, TanStack Table",
    "Next.js, Remix, Nuxt, SvelteKit, and Astro need an equivalent SSR and hydration workload."
  ];
  return renderPage({
    title: "Performance benchmarks",
    eyebrow: "4-Submodule Benchmarks & Live Browser Race Arena",
    lead: `Compare @susanbdev/ui, @susanbdev/state, @susanbdev/router, and @susanbdev/compiler across ${allMetrics.length} metrics, inspect retained CI evidence, and run isolated browser micro-benchmarks.`,
    prefix: "../",
    section: "benchmarks/",
    activeRoute: "benchmarks/",
    layout: "wide",
    allowFrames: true,
    scripts: ["controls.mjs"],
    versionLabel: model.siteMeta?.versionLabel ?? "v1.0.0",
    componentCount: model.siteMeta?.componentCount ?? 104,
    children: h("div", { className: "docs-bench-stage" },
      h(Stack, { gap: 5 },
        h(Paragraph, null, `${historical ? "Historical comparison" : "Current source comparison"}. Checkout ${status}. Competitive run ${model.revision.slice(0, 12)} from ${model.competitive.timestamp.slice(0, 10)}.`),
        h(HeroSummary, { heroMetrics, totalCount: allMetrics.length }),
        h(SubmoduleArena, { submodules, totalCount: allMetrics.length }),
        h(Qualification, { record: model.qualification }),
        h(Section, { id: "build", title: "Current VUI build" },
          model.buildTiming && h(Paragraph, null,
            `${model.buildTiming.workload}: ${formatMs(model.buildTiming.elapsedMs)} wall clock, ${model.buildTiming.samples} run on ${model.buildTiming.environment.platform}/${model.buildTiming.environment.arch}, ${model.buildTiming.environment.cpu}.`),
          h(DataTable, {
            caption: "Measured directly from the assets used by this docs build.",
            columns: ["Artifact", "Raw", "Gzip", "Brotli", "SHA-256"],
            rows: model.build.map((row) => [row.label, formatBytes(row.raw), formatBytes(row.gzip), formatBytes(row.brotli), h("code", null, row.sha256)])
          })),
        h(ConsumerEvidence, { record: model.consumer }),
        h(Competition, { report: model.competitive, historical }),
        h(RuntimeEvidence, { model }),
        h(FrameworkComparison, { framework: model.framework }),
        h(Section, { id: "relative", title: "Repository performance review" },
          h(Paragraph, null, `${model.relative.recordCount} asset records were identical in PR #7 under Node 24. This is the historical budget-policy transition audit.`),
          h(DataTable, {
            caption: "Gzip build evidence from the exact PR base and candidate.",
            columns: ["Artifact", `Base ${model.relative.base.slice(0, 12)}`, `Candidate ${model.relative.candidate.slice(0, 12)}`],
            rows: model.relative.gzipRows.map(([name, from, to]) => [name, formatBytes(from), formatBytes(to)])
          }),
          h(Link, { href: relativeEvidenceUrl }, "Open exact revision evidence")),
        h(Section, { id: "coverage", title: "Comparison coverage still open" },
          ...coverage.map((value) => h(Paragraph, { key: value }, value)),
          h(Paragraph, null, "Fresh comparisons require the same fixture, build settings, browser, and hardware. External peer baselines in the submodule matrix can be explored via Test Live."))
      )
    )
  });
}

export function renderRaceLaneDocument() {
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join("; ");
  return [
    "<!doctype html>",
    '<html lang="en" data-theme="dark">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow">',
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    "<title>Vespoli Live Race Lane</title>",
    '<link rel="icon" type="image/png" href="../preview-sample.png">',
    '<link rel="stylesheet" href="../styles.css">',
    '<script defer src="race-lane.js"></script>',
    "</head>",
    '<body class="race-lane-body" data-theme="dark">',
    '<main id="main">',
    '<h1 class="race-lane-title" id="race-status">Live Benchmark Race Lane</h1>',
    '<div id="race-stage" class="race-lane-stage"></div>',
    "</main>",
    "</body>",
    "</html>"
  ].join("\n") + "\n";
}

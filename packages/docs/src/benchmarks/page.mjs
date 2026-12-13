import { createElement as h } from "react";
import { localLink, renderPage } from "../site/page.mjs";
import {
  Card, HeaderCell, Heading, Link, Paragraph,
  Stack, Table, TableBody, TableCell, TableHead, TableRow
} from "../../../ui/dist/esm/index.js";
import { FrameworkComparison } from "./framework.mjs";
import { evidenceUrl, relativeEvidenceUrl, snapshotRevision } from "./report.mjs";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const bytes = (value) => value === undefined ? null : `${number.format(value)} B`;
const ms = (value) => value === undefined ? null : `${number.format(value)} ms`;
const cpu = (row, key) => row[key] ? `${ms(row[key].medianMs)} / ${ms(row[key].p95Ms)}` : null;
const scope = new Map([
  ["vespoli-ui", "Vespoli UI"], ["raw-html-css", "Raw HTML + CSS"], ["mui", "Material UI"],
  ["antd", "Ant Design"], ["bootstrap", "Bootstrap"], ["radix-ui", "Radix Primitives"],
  ["vanilla-extract", "Static class model"], ["stylex", "StyleX"]
]);

function DataTable({ caption, columns, rows }) {
  return h("div", { className: "benchmark-scroll", tabIndex: 0, role: "region", "aria-label": caption },
    h(Table, null,
      h("caption", { className: "benchmark-caption" }, caption),
      h(TableHead, null, h(TableRow, null, ...columns.map((label) =>
        h(HeaderCell, { key: label, scope: "col" }, label)))),
      h(TableBody, null, ...rows.map(([label, ...cells]) =>
        h(TableRow, { key: label }, h(HeaderCell, { scope: "row" }, label),
          ...cells.map((value, i) => h(TableCell, { key: columns[i + 1] }, value ?? "No result")))))
    )
  );
}

function Section({ id, title, children }) {
  return h(Card, { id }, h(Stack, { gap: 3 }, h(Heading, { level: 2 }, title), children));
}

function Qualification({ record }) {
  const { report, revision } = record;
  const { nodeVersion, reactVersion, bundler, cpuModel } = report.environment;
  return h(Section, { id: "qualification", title: "V1 qualification / 200 services" },
    h(Paragraph, null, "The same server-rendered table has 200 names, IDs and status buttons. Hydration keeps the original button. A click activates the first paused service while another row stays unchanged."),
    h(DataTable, {
      caption: "Retained run at " + revision.slice(0, 12) + ". Times show median / p95 in milliseconds.",
      columns: ["Implementation", "Button gzip", "Server render", "First contentful paint", "Hydration", "Click update"],
      rows: report.browserTrials.map(row => {
        const item = report.competitors.find(candidate => candidate.id === row.id);
        return [scope.get(row.id) + " " + item.version, bytes(item.singleButton.totalGzipBytes),
          cpu(item, "ssrRender200Rows"), cpu(row, "paint"), cpu(row, "hydration"), cpu(row, "update")];
      })
    }),
    h(Paragraph, null, "Server rendering used five warmups and 30 samples. Chromium used four warmup rounds, then 20 fresh documents per library in rotating order. The median averages the center pair. The p95 uses nearest rank."),
    h(Paragraph, null, "Button size sums JavaScript and CSS at gzip level 9, including all six VUI foundations and excluding React peers. The larger showcase fixtures differ and are excluded here."),
    h(Paragraph, null, "In-memory responses exclude network latency. Hydration and click timing end at the layout effect, before display. This local run cannot establish field INP, hosted edge latency or performance on other machines."),
    h(Paragraph, null, [report.timestamp, nodeVersion, "React " + reactVersion, bundler, "Chromium " + report.chromium, cpuModel].join(" / ")),
    h(Paragraph, null, localLink("qualification.json", "Download the retained results and browser samples", { download: true }),
      " / ", h(Link, { href: "https://github.com/susanbdev/vespoli-ui/tree/" + revision + "/bench/competitive" }, "View the exact benchmark source")));
}

function Competition({ report, historical }) {
  const comparable = report.competitors.filter((row) => row.workloadParity === "equivalent-component-workload");
  const contexts = report.competitors.filter((row) => row.workloadParity !== "equivalent-component-workload");
  const gzip = (row) => row.totalGzipBytes;
  const brotli = (row) => row.jsBrotliBytes + row.cssBrotliBytes;
  return h(Section, { id: "libraries", title: "Component library comparison" },
    h(Paragraph, null, `${report.environment.nodeVersion}, React ${report.environment.reactVersion}, ${report.environment.bundler}, ${report.environment.cpuModel}. Recorded ${report.timestamp}. React peers are externalized. SSR uses 30 measured iterations after five warmups.`),
    h(DataTable, {
      caption: historical ? "Historical fixtures with varying markup and control options." :
        "Matched button and 200-row server render. Surface sizes illustrate different feature sets.",
      columns: ["Library", "Version", "Button total gzip", "Button JS / CSS gzip", "Button Brotli",
        "Surface total gzip", "Surface JS / CSS gzip", "Surface Brotli", "Style engine gzip", "SSR median / p95"],
      rows: comparable.map((row) => [scope.get(row.id) ?? row.label, row.version,
        bytes(gzip(row.singleButton)), `${bytes(row.singleButton.jsGzipBytes)} / ${bytes(row.singleButton.cssGzipBytes)}`,
        bytes(brotli(row.singleButton)), bytes(gzip(row.multiSurface)),
        `${bytes(row.multiSurface.jsGzipBytes)} / ${bytes(row.multiSurface.cssGzipBytes)}`,
        bytes(brotli(row.multiSurface)), bytes(row.singleButton.runtimeStyleEngineGzipBytes), cpu(row,"ssrRender200Rows")])
    }),
    h(DataTable, {
      caption: "Other measured workloads. Compare within the scope shown.",
      columns: ["Library", "Version", "Workload", "Control gzip", "Surface gzip", "Full CSS gzip", "SSR median / p95"],
      rows: contexts.map((row) => [scope.get(row.id) ?? row.label, row.version, row.workloadDisclosure,
        bytes(gzip(row.singleButton)), bytes(gzip(row.multiSurface)), bytes(row.fullAggregateCssGzipBytes),
        cpu(row,"ssrRender200Rows")])
    }),
    h(Paragraph, null, `Full VUI stylesheet measured ${bytes(comparable.find((row) => row.id === "vespoli-ui")?.fullAggregateCssGzipBytes)} gzip in this run. This is a different measurement from a component's granular CSS.`),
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
      rows: competitive.browserTrials.map(row =>
        [scope.get(row.id), cpu(row, "paint"), cpu(row, "hydration"), cpu(row, "update")])
    }),
    competitive.browserTrials && h(Paragraph, null,
      "Local responses in memory. Each button updates one service. Handler time excludes input delay and subsequent paint. Vespoli CSS includes all six foundations."),
    h(DataTable, {
      caption: "Synthetic DOM reconciliation. No browser layout or paint.",
      columns: ["Fixture", "100-row mount median / p95", "One-row update median / p95"],
      rows: competitive.competitors.filter((row) => row.domMount100Rows).map((row) =>
        [scope.get(row.id) ?? row.label, cpu(row,"domMount100Rows"), cpu(row,"domSingleRowUpdate")])
    }),
    h(DataTable, {
      caption: "VUI browser and edge evidence from the retained V1 snapshot.",
      columns: ["Measurement", "Observed value", "Method"],
      rows: [
        ["First contentful paint", browser.paintMetricSample.replace("fcp:", "").replace("ms", " ms"), "One recorded sample"],
        ["Accessibility violations", browser.axeViolations, "axe-core across five themes"],
        ["CSP violations", browser.cspViolations, "Strict CSP browser suite"],
        ["Hydration errors", browser.hydrationErrors, "Chromium, Firefox, and WebKit matrix"],
        ["Cold TTFB", ms(edge.coldTtfbMs), edge.runtime],
        ["Warm TTFB median / p95", `${ms(edge.medianWarmTtfbMs)} / ${ms(edge.p95WarmTtfbMs)}`, "Local loopback workerd"],
        ["Warm total median", ms(edge.medianWarmTotalMs), "Local loopback workerd"],
        ["Worker bundle", bytes(edge.workerBundleBytes), "Compiled worker bytes"],
        ["RSS delta", bytes(edge.rssDeltaBytes), "Process RSS in the retained run"],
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
        .map(({ id, bytes: raw, gzipBytes }) => [id, bytes(raw), bytes(gzipBytes)])
    }),
    h(DataTable, {
      caption: "Component costs and added gzip bytes against the recorded workload",
      columns: ["Component", "Standalone JS gzip", "Standalone CSS gzip", "JS delta", "CSS delta"],
      rows: record.components.map((name) => {
        const delta = (kind) => {
          const asset = assets.get(`consumer:marginal:${name}:${kind}`);
          const baseline = assets.get(asset?.consumerBaselineId);
          return asset && baseline ? bytes(asset.gzipBytes - baseline.gzipBytes) : undefined;
        };
        return [name, bytes(assets.get(`component:${name}:js`)?.gzipBytes),
          bytes(assets.get(`component:${name}:css`)?.gzipBytes), delta("js"), delta("css")];
      })
    }),
    localLink("evidence.json", "Download measurement evidence", { download: true }));
}

export function renderBenchmarks(model) {
  const revision = model.checkout.revision;
  const status = !revision ? "Source revision unavailable in this exported build"
    : `${revision.slice(0, 12)}${model.checkout.clean ? "" : " / modified benchmark inputs"}`;
  const historical = !model.fresh;
  const coverage = [
    "shadcn/ui, Chakra UI, Mantine, React Aria Components, Headless UI, Fluent UI, Carbon, Spectrum, Primer, PrimeReact, MUI Joy",
    "PrimeVue, Vuetify, Quasar, PrimeNG, Angular Material, Web Awesome, Bootstrap JS",
    "Tailwind CSS, daisyUI, Foundation, AG Grid, TanStack Table",
    "Next.js, Remix, Nuxt, SvelteKit, and Astro need an equivalent SSR and hydration workload."
  ];
  return renderPage({
    title: "Performance benchmarks", prefix: "../", section: "benchmarks/",
    scripts: ["controls.mjs"],
    children: h(Stack, { gap: 5 },
      h(Paragraph, null, `${historical ? "Historical comparison" : "Current source comparison"}. Checkout ${status}. Competitive run ${model.revision.slice(0, 12)} from ${model.competitive.timestamp.slice(0, 10)}.`),
      h(Qualification, { record: model.qualification }),
      h(Section, { id: "build", title: "Current VUI build" },
        model.buildTiming && h(Paragraph, null,
          `${model.buildTiming.workload}: ${ms(model.buildTiming.elapsedMs)} wall clock, ${model.buildTiming.samples} run on ${model.buildTiming.environment.platform}/${model.buildTiming.environment.arch}, ${model.buildTiming.environment.cpu}.`),
        h(DataTable, { caption: "Measured directly from the assets used by this docs build.",
          columns: ["Artifact", "Raw", "Gzip", "Brotli", "SHA-256"],
          rows: model.build.map((row) => [row.label, bytes(row.raw), bytes(row.gzip), bytes(row.brotli), h("code", null, row.sha256)]) })),
      h(ConsumerEvidence, { record: model.consumer }),
      h(Competition, { report: model.competitive, historical }),
      h(RuntimeEvidence, { model }),
      h(FrameworkComparison, { framework: model.framework }),
      h(Section, { id: "relative", title: "Repository performance review" },
        h(Paragraph, null, `${model.relative.recordCount} asset records were identical in PR #7 under Node 24. This is the historical budget-policy transition audit.`),
        h(DataTable, { caption: "Gzip build evidence from the exact PR base and candidate.",
          columns: ["Artifact", `Base ${model.relative.base.slice(0, 12)}`, `Candidate ${model.relative.candidate.slice(0, 12)}`],
          rows: model.relative.gzipRows.map(([name, from, to]) => [name, bytes(from), bytes(to)]) }),
        h(Link, { href: relativeEvidenceUrl }, "Open exact revision evidence")),
      h(Section, { id: "coverage", title: "Comparison coverage still open" },
        ...coverage.map((value) => h(Paragraph, { key: value }, value)),
        h(Paragraph, null, "Fresh comparisons require the same fixture, build settings, browser, and hardware. These entries have no verified same-workload result in this dashboard."))
    )
  });
}

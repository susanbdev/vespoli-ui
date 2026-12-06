import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Badge, Card, Col, Container, HeaderCell, Heading, Link, Paragraph, Row, Shell,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, Toolbar
} from "vespoli-ui";
import { FrameworkComparison } from "./framework.mjs";
import { evidenceUrl, relativeEvidenceUrl, snapshotRevision } from "./report.mjs";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const bytes = (value) => value === undefined ? null : `${number.format(value)} B`;
const ms = (value) => value === undefined ? null : `${number.format(value)} ms`;
const cpu = (row, key) => row[key] ? `${ms(row[key].medianMs)} / ${ms(row[key].p95Ms)}` : null;
const scope = new Map([
  ["vespoli-ui", "Vespoli UI"], ["raw-html-css", "Raw HTML + CSS"], ["mui", "Material UI"],
  ["antd", "Ant Design"], ["bootstrap", "Bootstrap"], ["radix-ui", "Radix Primitives"],
  ["vanilla-extract", "vanilla-extract"], ["stylex", "StyleX"]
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

function Competition({ report, historical }) {
  const comparable = report.competitors.filter((row) => row.workloadParity === "equivalent-component-workload");
  const contexts = report.competitors.filter((row) => row.workloadParity !== "equivalent-component-workload");
  const gzip = (row) => row.totalGzipBytes;
  const brotli = (row) => row.jsBrotliBytes + row.cssBrotliBytes;
  return h(Section, { id: "libraries", title: "Component library comparison" },
    h(Paragraph, null, `${report.environment.nodeVersion}, React ${report.environment.reactVersion}, ${report.environment.bundler}, ${report.environment.cpuModel}. Recorded ${report.timestamp}. React peers are externalized. SSR uses 30 measured iterations after five warmups.`),
    h(DataTable, {
      caption: "Comparable fixtures. Button, multi-surface UI, and 200-row server render.",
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
    h(Paragraph, null, "The retained evidence has no same-workload browser FCP, INP, hydration, or edge TTFB comparison for peers. It has no numeric canvas frame-rate result."),
    h(Paragraph, null, h(Link, { href: evidenceUrl }, `Browser and edge run evidence / ${snapshotRevision.slice(0, 12)}`))
  );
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
  const document = h("html", { lang: "en" },
    h("head", null,
      h("meta", { charSet: "utf-8" }),
      h("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
      h("meta", { name: "robots", content: "noindex, nofollow" }),
      h("meta", { httpEquiv: "Content-Security-Policy", content: "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'" }),
      h("title", null, "Performance benchmarks | Vespoli UI"),
      h("link", { rel: "stylesheet", href: "../styles.css" }),
      h("link", { rel: "stylesheet", href: "dashboard.css" }),
      h("script", { type: "module", src: "controls.mjs" })),
    h("body", null,
      h(Shell, { className: "benchmark-shell", "data-vui-theme": "verdant", "data-theme": "dark" },
        h(Container, null, h(Row, null, h(Col, { xs: 12 },
          h("main", { className: "benchmark-main" },
            h(Stack, { gap: 5 },
              h(Toolbar, { justify: "between" },
                h("a", { className: "vui-link", href: "../" }, "Vespoli UI docs"),
                h(Badge, { tone: "accent" }, historical ? "Historical comparison" : "Current source comparison")),
              h("header", null,
                h(Heading, { level: 1, size: "xl" }, "Performance benchmarks"),
                h(Paragraph, null, `Checkout ${status}. Competitive run ${model.revision.slice(0, 12)} from ${model.competitive.timestamp.slice(0, 10)}.`)),
              h(Section, { id: "build", title: "Current VUI build" },
                h(DataTable, { caption: "Measured directly from the assets used by this docs build.",
                  columns: ["Artifact", "Raw", "Gzip", "Brotli", "SHA-256"],
                  rows: model.build.map((row) => [row.label, bytes(row.raw), bytes(row.gzip), bytes(row.brotli), h("code", null, row.sha256)]) })),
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
          )
        )))
      )
    )
  );
  return `<!doctype html>\n${renderToStaticMarkup(document)}\n`;
}

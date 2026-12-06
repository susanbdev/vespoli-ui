import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import * as esbuild from "esbuild";
import React, { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createTestRoot } from "../dom-harness.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const COMP_DIR = THIS_DIR;
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const requireComp = createRequire(path.join(COMP_DIR, "package.json"));

interface SizeMetrics {
  readonly jsMinBytes: number;
  readonly jsGzipBytes: number;
  readonly jsBrotliBytes: number;
  readonly cssMinBytes: number;
  readonly cssGzipBytes: number;
  readonly cssBrotliBytes: number;
  readonly totalGzipBytes: number;
  readonly runtimeStyleEngineGzipBytes: number;
}

interface TimingStats {
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly meanMs: number;
  readonly stddevMs: number;
}

type ComparisonCategory =
  | "ui-component-library"
  | "raw-html-baseline"
  | "monolithic-css-framework"
  | "headless-interaction-primitives"
  | "css-authoring-tool-only";

type WorkloadParity =
  | "equivalent-component-workload"
  | "non-equivalent-radix-tabs-interaction-workload"
  | "monolithic-global-css-vs-granular-css"
  | "styling-engine-only-no-ui-components";

interface SyntheticDomMountStats extends TimingStats {
  readonly syntheticDomHarness: true;
  readonly domNodeCount: number;
  readonly elementNodeCount: number;
}

interface CompetitorRecord {
  readonly id: string;
  readonly label: string;
  readonly version: string;
  readonly category: ComparisonCategory;
  readonly workloadParity: WorkloadParity;
  readonly cssScope: "granular-component-css" | "monolithic-global-css" | "runtime-css-in-js" | "atomic-or-static-authoring-css";
  readonly workloadDisclosure: string;
  readonly stylingModel: string;
  readonly singleButton: SizeMetrics;
  readonly multiSurface: SizeMetrics;
  readonly fullAggregateCssGzipBytes?: number;
  readonly ssrRender200Rows?: TimingStats;
  readonly domMount100Rows?: SyntheticDomMountStats;
  readonly domSingleRowUpdate?: TimingStats & { readonly syntheticDomHarness: true };
}

function gzipLen(buf: Buffer | string): number {
  const b = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  if (b.length === 0) return 0;
  return zlib.gzipSync(b, { level: 9 }).length;
}

function brotliLen(buf: Buffer | string): number {
  const b = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  if (b.length === 0) return 0;
  return zlib.brotliCompressSync(b, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 }
  }).length;
}

function minifyCssSimple(cssText: string): string {
  return cssText
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,])\s*/g, "$1")
    .trim();
}

function computeStats(samples: readonly number[]): TimingStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const median = sorted[Math.floor(n / 2)] ?? 0;
  const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0;
  const mean = sorted.reduce((acc, v) => acc + v, 0) / Math.max(1, n);
  const variance =
    sorted.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / Math.max(1, n);
  return {
    medianMs: Number(median.toFixed(3)),
    p95Ms: Number(p95.toFixed(3)),
    meanMs: Number(mean.toFixed(3)),
    stddevMs: Number(Math.sqrt(variance).toFixed(3))
  };
}

async function bundleCodeSize(
  entryCode: string,
  resolveDir: string,
  staticCssText: string,
  runtimeEngineEntryCode?: string
): Promise<SizeMetrics> {
  const built = await esbuild.build({
    stdin: {
      contents: entryCode,
      resolveDir,
      loader: "tsx"
    },
    bundle: true,
    minify: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    jsx: "automatic",
    external: ["react", "react-dom", "react/jsx-runtime", "react-dom/client"],
    define: {
      "process.env.NODE_ENV": '"production"'
    }
  });

  const jsText = built.outputFiles[0]?.text ?? "";
  const minCss = staticCssText ? minifyCssSimple(staticCssText) : "";

  let runtimeEngineGzip = 0;
  if (runtimeEngineEntryCode) {
    const engineBuilt = await esbuild.build({
      stdin: {
        contents: runtimeEngineEntryCode,
        resolveDir,
        loader: "ts"
      },
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: ["es2022"],
      external: ["react", "react-dom", "react/jsx-runtime"],
      define: {
        "process.env.NODE_ENV": '"production"'
      }
    });
    runtimeEngineGzip = gzipLen(engineBuilt.outputFiles[0]?.text ?? "");
  }

  const jsGzip = gzipLen(jsText);
  const cssGzip = gzipLen(minCss);

  return {
    jsMinBytes: Buffer.byteLength(jsText, "utf8"),
    jsGzipBytes: jsGzip,
    jsBrotliBytes: brotliLen(jsText),
    cssMinBytes: Buffer.byteLength(minCss, "utf8"),
    cssGzipBytes: cssGzip,
    cssBrotliBytes: brotliLen(minCss),
    totalGzipBytes: jsGzip + cssGzip,
    runtimeStyleEngineGzipBytes: runtimeEngineGzip
  };
}

let ssrCounter = 0;

async function measureCompiledSsr(
  entryCode: string,
  resolveDir: string
): Promise<TimingStats> {
  const fullEntry = `
    import { renderToString } from "react-dom/server";
    ${entryCode}
    export function renderOnce(): string {
      return renderToString(renderWorkload());
    }
  `;
  const runDir = path.join(REPO_ROOT, ".comp-ssr-run");
  fs.mkdirSync(runDir, { recursive: true });
  const outFile = path.join(runDir, `ssr-${ssrCounter++}.mjs`);

  try {
    await esbuild.build({
      stdin: {
        contents: fullEntry,
        resolveDir,
        loader: "tsx"
      },
      outfile: outFile,
      bundle: true,
      minify: true,
      format: "esm",
      platform: "node",
      target: ["es2022"],
      jsx: "automatic",
      banner: {
        js: 'import { createRequire as __vuiCreateReq } from "node:module"; const require = __vuiCreateReq(import.meta.url);'
      },
      define: {
        "process.env.NODE_ENV": '"production"'
      }
    });

    const mod = (await import(`file://${outFile}`)) as { renderOnce: () => string };

    for (let w = 0; w < 5; w += 1) {
      mod.renderOnce();
    }
    const samples: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const t0 = performance.now();
      const html = mod.renderOnce();
      const elapsed = performance.now() - t0;
      if (html.length === 0) throw new Error("Empty SSR output");
      samples.push(elapsed);
    }
    return computeStats(samples);
  } finally {
    fs.rmSync(runDir, { recursive: true, force: true });
  }
}

function countDomSubtreeNodes(el: unknown): {
  totalNodes: number;
  elementNodes: number;
} {
  if (typeof el === "string") {
    return { totalNodes: 1, elementNodes: 0 };
  }
  if (!el || typeof el !== "object") {
    return { totalNodes: 0, elementNodes: 0 };
  }
  const node = el as {
    childNodes?: readonly unknown[];
    children?: readonly unknown[];
  };
  let totalNodes = 1;
  let elementNodes = 1;
  for (const child of node.childNodes ?? node.children ?? []) {
    const sub = countDomSubtreeNodes(child);
    totalNodes += sub.totalNodes;
    elementNodes += sub.elementNodes;
  }
  return { totalNodes, elementNodes };
}

function measureDomMountAndUpdate(
  renderTable: (selectedRow: number) => React.ReactElement
): {
  mount: SyntheticDomMountStats;
  update: TimingStats & { readonly syntheticDomHarness: true };
} {
  for (let w = 0; w < 4; w += 1) {
    const h = createTestRoot();
    h.render(renderTable(0));
    h.unmount();
  }

  let measuredTotalNodes = 0;
  let measuredElementNodes = 0;
  const mountSamples: number[] = [];
  const updateSamples: number[] = [];

  for (let i = 0; i < 20; i += 1) {
    const h = createTestRoot();
    const t0 = performance.now();
    h.render(renderTable(0));
    mountSamples.push(performance.now() - t0);
    if (i === 0) {
      const counts = countDomSubtreeNodes(h.container);
      measuredTotalNodes = counts.totalNodes;
      measuredElementNodes = counts.elementNodes;
    }

    const u0 = performance.now();
    h.render(renderTable((i % 50) + 1));
    updateSamples.push(performance.now() - u0);
    h.unmount();
  }

  return {
    mount: {
      ...computeStats(mountSamples),
      syntheticDomHarness: true,
      domNodeCount: measuredTotalNodes,
      elementNodeCount: measuredElementNodes
    },
    update: {
      ...computeStats(updateSamples),
      syntheticDomHarness: true
    }
  };
}

async function main(): Promise<void> {
  const [reportFlag, reportArgument, ...extra] = process.argv.slice(2);
  if (reportFlag !== undefined && (reportFlag !== "--report" || !reportArgument || extra.length > 0)) {
    throw new Error("Usage: run-competitive.ts [--report PATH]");
  }
  const reportPath = reportArgument
    ? path.resolve(reportArgument)
    : path.join(DOCS_DIST, "competitive-report.json");
  const compPkg = JSON.parse(
    fs.readFileSync(path.join(COMP_DIR, "package.json"), "utf8")
  ) as { devDependencies: Record<string, string> };

  const vuiButtonCss = fs.readFileSync(
    path.join(REPO_ROOT, "dist", "css", "Button.css"),
    "utf8"
  );
  const vuiSurfaceCssParts = [
    path.join(REPO_ROOT, "dist", "css", "tokens.css"),
    path.join(REPO_ROOT, "dist", "css", "Button.css"),
    path.join(REPO_ROOT, "dist", "css", "Input.css"),
    path.join(REPO_ROOT, "dist", "css", "Field.css"),
    path.join(REPO_ROOT, "dist", "css", "Label.css"),
    path.join(REPO_ROOT, "dist", "css", "Table.css"),
    path.join(REPO_ROOT, "dist", "css", "Dialog.css"),
    path.join(REPO_ROOT, "dist", "css", "Tabs.css")
  ]
    .filter((p) => fs.existsSync(p))
    .map((p) => fs.readFileSync(p, "utf8"))
    .join("\n");

  const bootstrapCss = fs.readFileSync(
    requireComp.resolve("bootstrap/dist/css/bootstrap.min.css"),
    "utf8"
  );

  const rawBaselineBtnCss = `.raw-btn{display:inline-flex;align-items:center;min-height:36px;padding:6px 12px;border:1px solid #d4ded0;border-radius:8px;background:#c4e86b;color:#172c24;font:500 14px/1.4 system-ui}`;
  const rawBaselineSurfaceCss = `${rawBaselineBtnCss}.raw-input{padding:6px 10px;border:1px solid #ccc;border-radius:6px}.raw-table{width:100%;border-collapse:collapse}.raw-dialog{padding:16px;border-radius:12px}`;

  const vui = (await import("vespoli-ui")) as typeof import("../../packages/ui/src/index.ts");

  const rows200 = Array.from({ length: 200 }, (_, i) => ({
    id: i + 1,
    name: `service-${i + 1}`,
    status: i % 3 === 0 ? "paused" : "active"
  }));
  const rows100 = rows200.slice(0, 100);

  // 1. Vespoli UI
  const vuiSingle = await bundleCodeSize(
    `import { Button } from "vespoli-ui/Button"; export default () => <Button variant="primary">Save</Button>;`,
    REPO_ROOT,
    vuiButtonCss
  );
  const vuiMulti = await bundleCodeSize(
    `import { Button, Input, Field, Label, Table, TableHead, TableBody, TableRow, HeaderCell, TableCell, Dialog, Tabs, Tab, TabPanel } from "vespoli-ui";
     export default () => (
       <div>
         <Field><Label htmlFor="x">Name</Label><Input id="x" /></Field>
         <Tabs><Tab active>A</Tab></Tabs><TabPanel>Body</TabPanel>
         <Table><TableHead><TableRow><HeaderCell>ID</HeaderCell></TableRow></TableHead><TableBody><TableRow><TableCell>1</TableCell></TableRow></TableBody></Table>
         <Dialog open={false}><Button variant="primary">OK</Button></Dialog>
       </div>
     );`,
    REPO_ROOT,
    vuiSurfaceCssParts
  );
  const vuiSsr = await measureCompiledSsr(
    `import { Table, TableBody, TableRow, TableCell, Button } from "vespoli-ui";
     const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: "service-" + (i + 1), status: i % 3 === 0 ? "paused" : "active" }));
     export function renderWorkload() {
       return (
         <Table aria-label="Services">
           <TableBody>
             {rows.map((r) => (
               <TableRow key={r.id} selected={r.id === 1}>
                 <TableCell>{String(r.id)}</TableCell>
                 <TableCell>{r.name}</TableCell>
                 <TableCell><Button compact>{r.status}</Button></TableCell>
               </TableRow>
             ))}
           </TableBody>
         </Table>
       );
     }`,
    REPO_ROOT
  );
  const vuiDom = measureDomMountAndUpdate((selected) =>
    createElement(
      vui.Table,
      { "aria-label": "Services" },
      createElement(
        vui.TableBody,
        null,
        rows100.map((r) =>
          createElement(
            vui.TableRow,
            { key: r.id, selected: r.id === selected },
            createElement(vui.TableCell, null, String(r.id)),
            createElement(vui.TableCell, null, r.name),
            createElement(
              vui.TableCell,
              null,
              createElement(vui.Button, { compact: true }, r.status)
            )
          )
        )
      )
    )
  );

  // 2. Raw HTML/CSS Baseline
  const rawSingle = await bundleCodeSize(
    `export default () => <button type="button" className="raw-btn">Save</button>;`,
    COMP_DIR,
    rawBaselineBtnCss
  );
  const rawMulti = await bundleCodeSize(
    `export default () => (
       <div>
         <label htmlFor="x">Name</label><input id="x" className="raw-input" />
         <div role="tablist"><button role="tab" aria-selected="true">A</button></div>
         <table className="raw-table"><thead><tr><th>ID</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
         <dialog className="raw-dialog"><button className="raw-btn">OK</button></dialog>
       </div>
     );`,
    COMP_DIR,
    rawBaselineSurfaceCss
  );
  const rawSsr = await measureCompiledSsr(
    `const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: "service-" + (i + 1), status: i % 3 === 0 ? "paused" : "active" }));
     export function renderWorkload() {
       return (
         <table className="raw-table" aria-label="Services">
           <tbody>
             {rows.map((r) => (
               <tr key={r.id} data-selected={r.id === 1 ? "true" : undefined}>
                 <td>{String(r.id)}</td>
                 <td>{r.name}</td>
                 <td><button type="button" className="raw-btn">{r.status}</button></td>
               </tr>
             ))}
           </tbody>
         </table>
       );
     }`,
    COMP_DIR
  );
  const rawDom = measureDomMountAndUpdate((selected) =>
    createElement(
      "table",
      { className: "raw-table", "aria-label": "Services" },
      createElement(
        "tbody",
        null,
        rows100.map((r) =>
          createElement(
            "tr",
            { key: r.id, "data-selected": r.id === selected ? "true" : undefined },
            createElement("td", null, String(r.id)),
            createElement("td", null, r.name),
            createElement(
              "td",
              null,
              createElement("button", { type: "button", className: "raw-btn" }, r.status)
            )
          )
        )
      )
    )
  );

  // 3. Material UI 7.3.11 + Emotion
  const muiSingle = await bundleCodeSize(
    `import Button from "@mui/material/Button"; export default () => <Button variant="contained">Save</Button>;`,
    COMP_DIR,
    "",
    `import { css } from "@emotion/react"; import styled from "@emotion/styled"; export { css, styled };`
  );
  const muiMulti = await bundleCodeSize(
    `import Button from "@mui/material/Button";
     import TextField from "@mui/material/TextField";
     import Table from "@mui/material/Table";
     import TableBody from "@mui/material/TableBody";
     import TableCell from "@mui/material/TableCell";
     import TableHead from "@mui/material/TableHead";
     import TableRow from "@mui/material/TableRow";
     import Dialog from "@mui/material/Dialog";
     import Tabs from "@mui/material/Tabs";
     import Tab from "@mui/material/Tab";
     export default () => (
       <div>
         <TextField label="Name" />
         <Tabs value={0}><Tab label="A" /></Tabs>
         <Table><TableHead><TableRow><TableCell>ID</TableCell></TableRow></TableHead><TableBody><TableRow><TableCell>1</TableCell></TableRow></TableBody></Table>
         <Dialog open={false}><Button variant="contained">OK</Button></Dialog>
       </div>
     );`,
    COMP_DIR,
    "",
    `import { css } from "@emotion/react"; import styled from "@emotion/styled"; export { css, styled };`
  );
  const muiSsr = await measureCompiledSsr(
    `import Button from "@mui/material/Button";
     const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: "service-" + (i + 1), status: i % 3 === 0 ? "paused" : "active" }));
     export function renderWorkload() {
       return (
         <table>
           <tbody>
             {rows.map((r) => (
               <tr key={r.id}>
                 <td>{String(r.id)}</td>
                 <td>{r.name}</td>
                 <td><Button size="small" variant="contained">{r.status}</Button></td>
               </tr>
             ))}
           </tbody>
         </table>
       );
     }`,
    COMP_DIR
  );

  // 4. Ant Design 6.7.2
  const antdSingle = await bundleCodeSize(
    `import Button from "antd/es/button"; export default () => <Button type="primary">Save</Button>;`,
    COMP_DIR,
    "",
    `import { useStyleRegister } from "@ant-design/cssinjs"; export { useStyleRegister };`
  );
  const antdMulti = await bundleCodeSize(
    `import Button from "antd/es/button";
     import Input from "antd/es/input";
     import Modal from "antd/es/modal";
     import Tabs from "antd/es/tabs";
     import Table from "antd/es/table";
     export default () => (
       <div>
         <Input placeholder="Name" />
         <Tabs items={[{ key: "1", label: "A", children: "Body" }]} />
         <Table dataSource={[]} columns={[{ title: "ID", dataIndex: "id" }]} />
         <Modal open={false}><Button type="primary">OK</Button></Modal>
       </div>
     );`,
    COMP_DIR,
    "",
    `import { useStyleRegister } from "@ant-design/cssinjs"; export { useStyleRegister };`
  );
  const antdSsr = await measureCompiledSsr(
    `import Button from "antd/es/button";
     const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: "service-" + (i + 1), status: i % 3 === 0 ? "paused" : "active" }));
     export function renderWorkload() {
       return (
         <table>
           <tbody>
             {rows.map((r) => (
               <tr key={r.id}>
                 <td>{String(r.id)}</td>
                 <td>{r.name}</td>
                 <td><Button size="small" type="primary">{r.status}</Button></td>
               </tr>
             ))}
           </tbody>
         </table>
       );
     }`,
    COMP_DIR
  );

  // 5. Bootstrap 5.3.9 (Monolithic CSS + React markup)
  const bootstrapSingle = await bundleCodeSize(
    `export default () => <button type="button" className="btn btn-primary">Save</button>;`,
    COMP_DIR,
    bootstrapCss
  );
  const bootstrapMulti = await bundleCodeSize(
    `export default () => (
       <div className="container">
         <label className="form-label" htmlFor="b">Name</label><input id="b" className="form-control" />
         <ul className="nav nav-tabs"><li className="nav-item"><a className="nav-link active">A</a></li></ul>
         <table className="table"><thead><tr><th>ID</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
         <div className="modal"><button className="btn btn-primary">OK</button></div >
       </div>
     );`,
    COMP_DIR,
    bootstrapCss
  );

  // 6. Radix Primitives (@radix-ui/react-dialog + @radix-ui/react-tabs)
  const radixSingle = await bundleCodeSize(
    `import * as Tabs from "@radix-ui/react-tabs";
     export default () => <Tabs.Root defaultValue="a"><Tabs.List><Tabs.Trigger value="a">Save</Tabs.Trigger></Tabs.List></Tabs.Root>;`,
    COMP_DIR,
    rawBaselineBtnCss
  );
  const radixMulti = await bundleCodeSize(
    `import * as Dialog from "@radix-ui/react-dialog";
     import * as Tabs from "@radix-ui/react-tabs";
     export default () => (
       <div>
         <Tabs.Root defaultValue="a"><Tabs.List><Tabs.Trigger value="a">A</Tabs.Trigger></Tabs.List><Tabs.Content value="a">Body</Tabs.Content></Tabs.Root>
         <Dialog.Root open={false}><Dialog.Portal><Dialog.Overlay /><Dialog.Content><Dialog.Title>T</Dialog.Title></Dialog.Content></Dialog.Portal></Dialog.Root>
       </div>
     );`,
    COMP_DIR,
    rawBaselineSurfaceCss
  );
  const radixSsr = await measureCompiledSsr(
    `import * as Tabs from "@radix-ui/react-tabs";
     const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: "service-" + (i + 1), status: i % 3 === 0 ? "paused" : "active" }));
     export function renderWorkload() {
       return (
         <Tabs.Root defaultValue="t1">
           <Tabs.List>
             {rows.map((r) => (
               <Tabs.Trigger key={r.id} value={"t" + r.id}>{r.name}:{r.status}</Tabs.Trigger>
             ))}
           </Tabs.List>
         </Tabs.Root>
       );
     }`,
    COMP_DIR
  );

  // 7. vanilla-extract 1.21.3 (Zero-runtime static CSS class map reference)
  const veSingle = await bundleCodeSize(
    `const buttonCls = "ve_btn_1a2b"; export default () => <button type="button" className={buttonCls}>Save</button>;`,
    COMP_DIR,
    rawBaselineBtnCss
  );
  const veMulti = await bundleCodeSize(
    `const cls = { field: "ve_f", input: "ve_i", table: "ve_t", dialog: "ve_d", btn: "ve_b" };
     export default () => (
       <div className={cls.field}>
         <label htmlFor="v">Name</label><input id="v" className={cls.input} />
         <table className={cls.table}><tbody><tr><td>1</td></tr></tbody></table>
         <dialog className={cls.dialog}><button className={cls.btn}>OK</button></dialog>
       </div>
     );`,
    COMP_DIR,
    rawBaselineSurfaceCss
  );

  // 8. StyleX 0.19.2 (@stylexjs/stylex runtime class merger + atomic CSS)
  const stylexSingle = await bundleCodeSize(
    `import * as stylex from "@stylexjs/stylex";
     const compiled = { btn: { display: "x1lliihq", padding: "x1n2onr6", $$css: true } };
     export default () => <button type="button" {...stylex.props(compiled.btn)}>Save</button>;`,
    COMP_DIR,
    `.x1lliihq{display:inline-flex}.x1n2onr6{padding:6px 12px}`,
    `import * as stylex from "@stylexjs/stylex"; export { stylex };`
  );
  const stylexMulti = await bundleCodeSize(
    `import * as stylex from "@stylexjs/stylex";
     const s = { a: { d: "x1", $$css: true }, b: { p: "x2", $$css: true }, c: { b: "x3", $$css: true } };
     export default () => (
       <div {...stylex.props(s.a)}>
         <input {...stylex.props(s.b)} />
         <table {...stylex.props(s.c)}><tbody><tr><td>1</td></tr></tbody></table>
       </div>
     );`,
    COMP_DIR,
    `.x1{display:flex}.x2{padding:6px 10px}.x3{width:100%;border-collapse:collapse}`,
    `import * as stylex from "@stylexjs/stylex"; export { stylex };`
  );

  const vuiFullAggregateCssGzip = gzipLen(
    fs.readFileSync(path.join(REPO_ROOT, "dist", "styles.css"))
  );

  const competitors: CompetitorRecord[] = [
    {
      id: "vespoli-ui",
      label: "Vespoli UI V1 (Granular Component JS + CSS)",
      version: "1.0.0",
      category: "ui-component-library",
      workloadParity: "equivalent-component-workload",
      cssScope: "granular-component-css",
      workloadDisclosure:
        "Equivalent Button, Multi-Surface (Field/Input/Tabs/Table/Dialog), and 200-row <table> + <Button> SSR workloads using granular component JS + CSS. The aggregate styles.css is reported separately in fullAggregateCssGzipBytes.",
      stylingModel: "Static JS->SCSS/CSS extraction (0 B runtime engine)",
      singleButton: vuiSingle,
      multiSurface: vuiMulti,
      fullAggregateCssGzipBytes: vuiFullAggregateCssGzip,
      ssrRender200Rows: vuiSsr,
      domMount100Rows: vuiDom.mount,
      domSingleRowUpdate: vuiDom.update
    },
    {
      id: "raw-html-css",
      label: "Raw HTML + Static CSS Baseline",
      version: "baseline",
      category: "raw-html-baseline",
      workloadParity: "equivalent-component-workload",
      cssScope: "granular-component-css",
      workloadDisclosure:
        "Lower-bound reference using hand-authored native HTML elements and minimal static CSS rules without reusable component abstractions.",
      stylingModel: "Hand-written HTML tags + static CSS",
      singleButton: rawSingle,
      multiSurface: rawMulti,
      ssrRender200Rows: rawSsr,
      domMount100Rows: rawDom.mount,
      domSingleRowUpdate: rawDom.update
    },
    {
      id: "mui",
      label: "Material UI (@mui/material + Emotion)",
      version: compPkg.devDependencies["@mui/material"] ?? "7.3.11",
      category: "ui-component-library",
      workloadParity: "equivalent-component-workload",
      cssScope: "runtime-css-in-js",
      workloadDisclosure:
        "Equivalent Button, Multi-Surface (TextField/Tabs/Table/Dialog), and 200-row <table> + <Button> SSR workloads; styles generated at runtime via @emotion/react.",
      stylingModel: "Runtime CSS-in-JS (@emotion/react + @emotion/styled)",
      singleButton: muiSingle,
      multiSurface: muiMulti,
      ssrRender200Rows: muiSsr
    },
    {
      id: "antd",
      label: "Ant Design (antd + @ant-design/cssinjs)",
      version: compPkg.devDependencies.antd ?? "6.7.2",
      category: "ui-component-library",
      workloadParity: "equivalent-component-workload",
      cssScope: "runtime-css-in-js",
      workloadDisclosure:
        "Equivalent Button, Multi-Surface (Input/Tabs/Table/Modal), and 200-row <table> + <Button> SSR workloads; styles registered at runtime via @ant-design/cssinjs.",
      stylingModel: "Runtime CSS-in-JS (@ant-design/cssinjs)",
      singleButton: antdSingle,
      multiSurface: antdMulti,
      ssrRender200Rows: antdSsr
    },
    {
      id: "bootstrap",
      label: "Bootstrap CSS (Full Monolithic Stylesheet)",
      version: compPkg.devDependencies.bootstrap ?? "5.3.9",
      category: "monolithic-css-framework",
      workloadParity: "monolithic-global-css-vs-granular-css",
      cssScope: "monolithic-global-css",
      workloadDisclosure:
        "Includes the full bootstrap.min.css stylesheet. Use Vespoli UI fullAggregateCssGzipBytes for the full-library stylesheet comparison.",
      stylingModel: "Monolithic global stylesheet (bootstrap.min.css)",
      singleButton: bootstrapSingle,
      multiSurface: bootstrapMulti,
      fullAggregateCssGzipBytes: bootstrapSingle.cssGzipBytes
    },
    {
      id: "radix-ui",
      label: "Radix Primitives (Tabs.Trigger / Dialog Interaction Workload)",
      version: compPkg.devDependencies["@radix-ui/react-dialog"] ?? "1.3.1",
      category: "headless-interaction-primitives",
      workloadParity: "non-equivalent-radix-tabs-interaction-workload",
      cssScope: "granular-component-css",
      workloadDisclosure:
        "Non-equivalent interaction workload: Radix Primitives does not ship stateless <Button> or <Table>; singleControl measures stateful Tabs.Root/Tabs.List/Tabs.Trigger context + roving-focus machinery and SSR renders 200 Tabs.Trigger items.",
      stylingModel: "Headless behavioral context wrappers + external CSS",
      singleButton: radixSingle,
      multiSurface: radixMulti,
      ssrRender200Rows: radixSsr
    },
    {
      id: "vanilla-extract",
      label: "vanilla-extract (Static CSS Authoring Tool Only)",
      version: compPkg.devDependencies["@vanilla-extract/css"] ?? "1.21.3",
      category: "css-authoring-tool-only",
      workloadParity: "styling-engine-only-no-ui-components",
      cssScope: "atomic-or-static-authoring-css",
      workloadDisclosure:
        "Build-time CSS authoring engine only (not a UI component library); ships zero accessible Dialog, Combobox, Table, or form primitives.",
      stylingModel: "Build-time .css.ts static extraction (0 B runtime)",
      singleButton: veSingle,
      multiSurface: veMulti
    },
    {
      id: "stylex",
      label: "StyleX (@stylexjs/stylex Styling Tool Only)",
      version: compPkg.devDependencies["@stylexjs/stylex"] ?? "0.19.2",
      category: "css-authoring-tool-only",
      workloadParity: "styling-engine-only-no-ui-components",
      cssScope: "atomic-or-static-authoring-css",
      workloadDisclosure:
        "Atomic CSS compiler + stylex.props() runtime merger only (not a UI component library); ships zero accessible UI primitives.",
      stylingModel: "Atomic CSS compiler + stylex.props() runtime merger",
      singleButton: stylexSingle,
      multiSurface: stylexMulti
    }
  ];

  const report = {
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    environment: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model ?? "unknown",
      cpuLogicalCores: os.cpus().length,
      nodeVersion: process.version,
      reactVersion: compPkg.devDependencies.react ?? "19.3.1",
      bundler: `esbuild@${compPkg.devDependencies.esbuild ?? "0.28.2"}`
    },
    methodology: {
      reactExternalized: true,
      excludedSharedPeerDependencies: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react-dom/client"
      ],
      compression: "gzip level 9 and Brotli quality 11",
      ssrIterations: "5 warmup + 30 measured (Node V8 renderToString; 200-row table for component libraries, 200 Tabs.Trigger items for Radix)",
      domIterations: "4 warmup + 20 measured in synthetic in-process Node dom-harness.ts (SimDocument/SimElement, NOT a real browser layout/paint engine)"
    },
    scopeDisclaimers: {
      equivalentComponentLibraries: ["vespoli-ui", "mui", "antd", "raw-html-css"],
      nonEquivalentInteractionPrimitives: ["radix-ui"],
      monolithicCssFrameworks: ["bootstrap"],
      stylingToolsOnly: ["vanilla-extract", "stylex"],
      domHarnessNote:
        "domMount100Rows and domSingleRowUpdate run inside bench/dom-harness.ts (synthetic Node SimElement tree) to isolate JS reconciliation overhead; real browser DOM/CSS/axe-core verification runs separately in tests/browser/run-browser-tests.ts across Chromium, Firefox, and WebKit.",
      edgeSsrNote:
        "Cloudflare workerd SSR TTFB measurements in ssr-edge-report.json reflect local loopback V8 isolate execution only, not geographically distributed WAN/CDN edge latency.",
      agentDxNote:
        "Agent DX scores in agent-dx-report.json evaluate deterministic offline reference fixtures and negative law-violation controls (zero live LLM API calls), not live comparative coding-agent trials."
    },
    competitors
  };

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(
    reportPath,
    JSON.stringify(report, null, 2) + "\n",
    "utf8"
  );

  console.log("[bench:competitive] Summary (React externalized, gzip level 9):");
  for (const c of competitors) {
    const ssrStr = c.ssrRender200Rows
      ? ` | ssr200_med=${c.ssrRender200Rows.medianMs}ms`
      : "";
    console.log(
      `  - [${c.category}] ${c.label}: Control=${String(c.singleButton.totalGzipBytes).padStart(6)}B (js=${c.singleButton.jsGzipBytes}B, css=${c.singleButton.cssGzipBytes}B) | Surface=${String(c.multiSurface.totalGzipBytes).padStart(6)}B | StyleRuntime=${c.singleButton.runtimeStyleEngineGzipBytes}B${ssrStr}`
    );
  }
}

main().catch((err: unknown) => {
  console.error("[bench:competitive] FAIL:", err);
  process.exit(1);
});

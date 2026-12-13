import { createElement as h } from "react";
import { Button, Card, Field, HeaderCell, Heading, Input, Label, Link, Paragraph, Row, Col,
  Select, Stack, Table, TableBody, TableCell, TableHead, TableRow } from "../../../ui/dist/esm/index.js";

const operations = [
  ["Create 1,000 rows", "ms"], ["Replace 1,000 rows", "ms"], ["Update every tenth row", "ms"],
  ["Select a row", "ms"], ["Swap two rows", "ms"], ["Remove one row", "ms"],
  ["Create 10,000 rows", "ms"], ["Append 1,000 rows", "ms"], ["Clear 1,000 rows", "ms"],
  ["Memory after load", "MB"], ["Memory after 1,000 rows", "MB"], ["Memory after five cycles", "MB"],
  ["Raw transfer", "kB"], ["Brotli transfer", "kB"], ["First paint", "ms"]
];

export function FrameworkComparison({ framework }) {
  const entries = framework.implementations.slice().sort((a, b) => {
    const first = a[3][0]?.[0] ?? Infinity;
    const second = b[3][0]?.[0] ?? Infinity;
    return first - second || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  });
  const featured = entries.filter((row) => row[2] !== null).length;
  return h(Card, { id: "frameworks" }, h(Stack, { gap: 3 },
    h(Heading, { level: 2 }, "UI framework benchmark"),
    h(Paragraph, null, `${framework.release} on ${framework.hardware}, ${framework.os}. These keyed table implementations share an upstream harness. VUI is a component library and has no entry in this run.`),
    h(Paragraph, null, h(Link, { href: framework.sourceUrl }, "Official framework results"), " / ",
      h(Link, { href: framework.assetUrl }, "Raw published data")),
    h(Row, { gutter: 3 },
      h(Col, { xs: 12, md: 4 }, h(Field, null,
        h(Label, { htmlFor: "framework-operation" }, "Operation"),
        h(Select, { id: "framework-operation" }, ...operations.map(([name, unit], i) =>
          h("option", { key: name, value: i }, `${name} (${unit})`))))),
      h(Col, { xs: 12, md: 4 }, h(Field, null,
        h(Label, { htmlFor: "framework-query" }, "Implementation"),
        h(Input, { id: "framework-query", type: "search", autoComplete: "off" }))),
      h(Col, { xs: 12, md: 4 }, h(Button, {
        id: "all-implementations", variant: "secondary", "aria-pressed": "false"
      }, `Show all ${entries.length} implementations`))
    ),
    h(Paragraph, { id: "framework-count", "aria-live": "polite" }, `${featured} of ${entries.length} implementations`),
    h("div", { className: "benchmark-scroll", tabIndex: 0, role: "region", "aria-label": "Framework results" },
      h(Table, null,
        h("caption", { className: "benchmark-caption" }, "Measurements from one browser release. Lower values are better."),
        h(TableHead, null, h(TableRow, null,
          ...["Implementation", "Median (ms)", "p95 (ms)", "Samples"].map((label, i) =>
            h(HeaderCell, { scope: "col", key: label, id: ["framework-name", "framework-median", "framework-p95", "framework-n"][i] },
              label)))),
        h(TableBody, { id: "framework-rows" }, ...entries.map(([version, implementation, label, results]) => {
          const [median, p95, samples] = results[0] ?? [];
          return h(TableRow, {
            key: implementation, hidden: label === null, "data-featured": String(label !== null),
            "data-implementation": `${label ?? ""} ${version} ${implementation}`, "data-samples": JSON.stringify(results)
          },
          h(TableCell, null, label ? `${label} / ${version}` : version),
          h(TableCell, null, median ?? "Unavailable"),
          h(TableCell, null, p95 ?? "Unavailable"),
          h(TableCell, null, samples ?? "Unavailable"));
        }))
      )
    ),
    h(Paragraph, null, "CPU medians use total duration. p95 uses nearest rank and appears only for repeated samples. First paint and transfer size are those of the upstream fixture.")
  ));
}

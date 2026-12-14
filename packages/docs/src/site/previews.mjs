// Live @susanbdev/ui preview renderers for all 104 primitives (strict CSP, zero inline styles, zero SVG).
import { createElement as h } from "react";
import * as UI from "../../../ui/dist/esm/index.js";
import { highlightCode } from "./highlight.mjs";

function renderInContext(name, props, ctx) {
  const { prefix = "../", keyPrefix = "p", interactive = false } = ctx;
  const buildPreviewId = (suffix) => `${keyPrefix}-${name.toLowerCase()}-${suffix}`;
  const tabIndex = interactive ? undefined : -1;

  switch (name) {
    case "Button":
      return h(UI.Button, { type: "button", variant: "primary", tabIndex, ...props }, props.children ?? "Deploy");
    case "ButtonGroup":
      return h(UI.ButtonGroup, { attached: true, ...props },
        h(UI.Button, { type: "button", variant: "secondary", compact: true, tabIndex }, "Plan"),
        h(UI.Button, { type: "button", variant: "primary", compact: true, tabIndex }, "Apply"));
    case "IconButton":
      return h(UI.IconButton, { type: "button", "aria-label": "Inspect node", variant: "secondary", tabIndex, ...props },
        h(UI.Icon, { name: "terminal" }));
    case "Chip":
      return h(UI.Chip, { type: "button", tabIndex, ...props }, props.children ?? "env:prod");
    case "ChipBar":
      return h(UI.ChipBar, { ...props },
        h(UI.Chip, { type: "button", tabIndex }, "env:prod"),
        h(UI.Chip, { type: "button", operator: "not", tabIndex }, "state:stale"));
    case "DigestChip":
      return h(UI.DigestChip, { type: "button", tone: "success", tabIndex, ...props }, props.children ?? "sha256:9f4a2c");
    case "Menu":
      return h(UI.Menu, { "aria-label": "Sample commands", ...props },
        h(UI.MenuItem, { type: "button", active: true, tabIndex }, "Inspect"),
        h(UI.MenuItem, { type: "button", destructive: true, tabIndex }, "Revoke"));
    case "MenuItem":
      return h(UI.Menu, { "aria-label": "Command preview" },
        h(UI.MenuItem, { type: "button", tabIndex, ...props }, props.children ?? "Inspect release"));
    case "Segment":
      return h(UI.Segments, { compact: true },
        h(UI.Segment, { type: "button", active: true, tabIndex, ...props }, props.children ?? "Live"),
        h(UI.Segment, { type: "button", tabIndex }, "Diff"));
    case "Segments":
      return h(UI.Segments, { compact: true, ...props },
        h(UI.Segment, { type: "button", active: true, tabIndex }, "UI"),
        h(UI.Segment, { type: "button", tabIndex }, "State"),
        h(UI.Segment, { type: "button", tabIndex }, "Router"));

    case "Input":
      return h(UI.Input, { type: "text", defaultValue: "edge-api.susanb.dev", "aria-label": "Service host", tabIndex, ...props });
    case "Textarea":
      return h(UI.Textarea, { rows: 2, defaultValue: "static-css=true\nruntime-bytes=0", "aria-label": "Policy notes", tabIndex, ...props });
    case "Select":
      return h(UI.Select, { defaultValue: "verdant", "aria-label": "Surface theme", tabIndex, ...props },
        h("option", { value: "verdant" }, "Verdant Forest"),
        h("option", { value: "dense" }, "Dense Ops"));
    case "Checkbox":
      return h(UI.Toolbar, null,
        h(UI.Checkbox, { id: buildPreviewId("cb"), defaultChecked: true, "aria-label": "Strict CSP", tabIndex, ...props }),
        h(UI.Label, { htmlFor: buildPreviewId("cb") }, "Strict CSP"));
    case "Radio":
      return h(UI.Toolbar, null,
        h(UI.Radio, { id: buildPreviewId("rad"), name: buildPreviewId("grp"), defaultChecked: true, "aria-label": "Static extraction", tabIndex, ...props }),
        h(UI.Label, { htmlFor: buildPreviewId("rad") }, "Static CSS"));
    case "Switch":
      return h(UI.Toolbar, null,
        h(UI.Switch, { id: buildPreviewId("sw"), defaultChecked: true, "aria-label": "Prefetch chunks", tabIndex, ...props }),
        h(UI.Label, { htmlFor: buildPreviewId("sw") }, "Prefetch"));
    case "Range":
      return h(UI.Range, { min: 0, max: 100, defaultValue: 72, "aria-label": "Cache budget", tabIndex, ...props });
    case "RangeField":
      return h(UI.RangeField, { compact: true, ...props },
        h(UI.Label, { htmlFor: buildPreviewId("rf") }, "Scale"),
        h(UI.Range, { id: buildPreviewId("rf"), min: 100, max: 5000, defaultValue: 1000, tabIndex }));
    case "FileInput":
      return h(UI.FileInput, { "aria-label": "Upload bundle", tabIndex, ...props });
    case "Label":
      return h(UI.Label, { ...props }, props.children ?? "Workspace email");
    case "Field":
      return h(UI.Field, { ...props },
        h(UI.Label, { htmlFor: buildPreviewId("fld") }, "Target host"),
        h(UI.Input, { id: buildPreviewId("fld"), compact: true, defaultValue: "vui.susanb.dev", tabIndex }));
    case "FieldHint":
      return h(UI.FieldHint, { ...props }, props.children ?? "Zero runtime style injection.");
    case "FieldError":
      return h(UI.FieldError, { ...props }, props.children ?? "Host must use HTTPS.");
    case "Fieldset":
      return h(UI.Fieldset, { ...props },
        h(UI.Legend, null, "Build policy"),
        h(UI.FieldHint, null, "Deterministic lockfile verified."));
    case "Legend":
      return h(UI.Fieldset, null, h(UI.Legend, { ...props }, props.children ?? "Access rules"));
    case "Form":
      return h(UI.Form, { density: "compact", ...props },
        h(UI.Toolbar, null,
          h(UI.Input, { compact: true, defaultValue: "main", "aria-label": "Branch name", tabIndex }),
          h(UI.Button, { type: "button", variant: "primary", compact: true, tabIndex }, "Sync")));
    case "ErrorSummary":
      return h(UI.ErrorSummary, { "aria-label": "Validation summary", ...props },
        h(UI.Paragraph, null, "1 required field needs review."));
    case "Combobox":
      return h(UI.Combobox, { defaultValue: "production", "aria-label": "Target cluster", compact: true, tabIndex, ...props });
    case "Autocomplete":
      return h(UI.Autocomplete, { ...props },
        h(UI.Combobox, { defaultValue: "canary", "aria-label": "Search cluster", compact: true, tabIndex }));
    case "Typeahead":
      return h(UI.Typeahead, { defaultValue: "@susanbdev/state", "aria-label": "Package search", tabIndex, ...props });
    case "Listbox":
      return h(UI.Listbox, { "aria-label": "Regions", ...props },
        h(UI.Option, { selected: true }, "wnam-edge"),
        h(UI.Option, null, "weur-edge"));
    case "Option":
      return h(UI.Listbox, { "aria-label": "Option preview" },
        h(UI.Option, { selected: true, ...props }, props.children ?? "wnam-edge"));
    case "MultiSelect":
      return h(UI.MultiSelect, { ...props },
        h(UI.Chip, { type: "button", tabIndex }, "ui"),
        h(UI.Chip, { type: "button", tabIndex }, "state"));
    case "FacetBar":
      return h(UI.FacetBar, { "aria-label": "Module facets", ...props },
        h(UI.Badge, { tone: "accent" }, "ui: 104"),
        " ",
        h(UI.Badge, { tone: "success" }, "state: 2"));
    case "FacetGroup":
      return h(UI.FacetGroup, { ...props },
        h(UI.Legend, null, "Submodule"),
        h(UI.Badge, { tone: "neutral" }, "compiler"));
    case "FacetItem":
      return h(UI.Listbox, { "aria-label": "Facet preview" }, h(UI.FacetItem, { facetKey: "ui", selected: true, ...props }, props.children ?? "ui (104)"));
    case "FacetList":
      return h(UI.FacetList, {
        "aria-label": "Submodule facets",
        items: [{ key: "ui", label: "ui" }, { key: "state", label: "state" }],
        selectedKeys: new Set(["ui"]),
        ...props
      });

    case "Table":
      return h(UI.Table, { "aria-label": "Package sizes", ...props },
        h(UI.TableHead, null, h(UI.TableRow, null, h(UI.HeaderCell, { scope: "col" }, "Pkg"), h(UI.HeaderCell, { scope: "col" }, "Gzip"))),
        h(UI.TableBody, null, h(UI.TableRow, null, h(UI.TableCell, null, "ui"), h(UI.TableCell, null, "946 B"))));
    case "TableHead":
      return h(UI.Table, { "aria-label": "Header preview" },
        h(UI.TableHead, { ...props }, h(UI.TableRow, null, h(UI.HeaderCell, { scope: "col" }, "Module"), h(UI.HeaderCell, { scope: "col" }, "Cost"))));
    case "TableBody":
      return h(UI.Table, { "aria-label": "Body preview" },
        h(UI.TableBody, { ...props }, h(UI.TableRow, null, h(UI.TableCell, null, "state"), h(UI.TableCell, null, "1.7 KiB"))));
    case "TableRow":
      return h(UI.Table, { "aria-label": "Row preview" },
        h(UI.TableBody, null, h(UI.TableRow, { selected: true, ...props }, h(UI.TableCell, null, "Button"), h(UI.TableCell, null, "991 B"))));
    case "HeaderCell":
      return h(UI.Table, { "aria-label": "HeaderCell preview" },
        h(UI.TableHead, null, h(UI.TableRow, null, h(UI.HeaderCell, { scope: "col", ...props }, props.children ?? "Latency (ms)"))));
    case "TableCell":
      return h(UI.Table, { "aria-label": "TableCell preview" },
        h(UI.TableBody, null, h(UI.TableRow, null, h(UI.TableCell, { align: "right", ...props }, props.children ?? "0.247 ms"))));
    case "VirtualTable":
      return h(UI.VirtualTable, { "aria-label": "Virtual table preview", ...props },
        h(UI.TableHead, null, h(UI.TableRow, null, h(UI.HeaderCell, { scope: "col" }, "Row"), h(UI.HeaderCell, { scope: "col" }, "State"))),
        h(UI.TableBody, null, h(UI.TableRow, null, h(UI.TableCell, null, "#4096"), h(UI.TableCell, null, "Live"))));
    case "VirtualSpacer":
      return h(UI.Table, { "aria-label": "VirtualSpacer preview" },
        h(UI.TableBody, null,
          h(UI.VirtualSpacer, { bit: 2, ...props }),
          h(UI.TableRow, null, h(UI.TableCell, null, "Windowed row"))));
    case "TreeTable":
      return h(UI.TreeTable, { "aria-label": "TreeTable preview", ...props },
        h(UI.TableBody, null,
          h(UI.TreeRow, { level: 1, expanded: true }, h(UI.TableCell, null, "packages/")),
          h(UI.TreeRow, { level: 2 }, h(UI.TableCell, null, "state/"))));
    case "TreeRow":
      return h(UI.TreeTable, { "aria-label": "TreeRow preview" },
        h(UI.TableBody, null, h(UI.TreeRow, { level: 2, expanded: true, ...props }, h(UI.TableCell, null, "routes/[id].tsx"))));
    case "List":
      return h(UI.List, { divided: true, ...props },
        h(UI.ListItem, null, "@susanbdev/ui"),
        h(UI.ListItem, null, "@susanbdev/state"));
    case "ListItem":
      return h(UI.List, null, h(UI.ListItem, { selected: true, ...props }, props.children ?? "Active slice"));
    case "Properties":
      return h(UI.Properties, { ...props },
        h(UI.PropertyItem, { term: "Runtime CSS", value: "0 B", mono: true }));
    case "PropertyItem":
      return h(UI.Properties, null, h(UI.PropertyItem, { term: "Cache", value: "1 hit", mono: true, ...props }));
    case "JsonTree":
      return h(UI.JsonTree, { "aria-label": "Vespoli manifest tree", data: { stack: "vespoli", runtimeCss: 0 }, maxDepth: 2, ...props });
    case "Disclosure":
      return h(UI.Disclosure, { ...props },
        h(UI.Summary, { tabIndex }, "Inspect SCSS"),
        h(UI.Code, null, "@layer vui.ui;"));
    case "Summary":
      return h(UI.Disclosure, null,
        h(UI.Summary, { tabIndex, ...props }, props.children ?? "View AST output"),
        h(UI.Text, null, "0 dynamic styles"));
    case "DagRail":
      return h(UI.DagRail, { ...props },
        h(UI.DagLane, { edge: "straight", node: "commit" }),
        h(UI.Code, null, "main+1"));
    case "DagLane":
      return h(UI.DagRail, null, h(UI.DagLane, { edge: "fork-right", node: "merge", ...props }), h(UI.Code, null, "v1.0.0"));
    case "Code":
      return h(UI.Code, { ...props }, props.children ?? "defineStore()");
    case "CodeBlock":
      return h(UI.CodeBlock, { ...props }, h("code", null, ...highlightCode('import { Button } from "@susanbdev/ui";', "tsx")));
    case "Empty":
      return h(UI.Empty, { ...props }, h(UI.Text, { tone: "muted" }, "0 runtime violations"));
    case "Avatar":
      return h(UI.Avatar, { tone: "accent", "aria-label": "Vespoli operator", ...props }, props.children ?? "VS");
    case "Figure":
      return h(UI.Figure, { ...props },
        h(UI.Badge, { tone: "success" }, "100% static"),
        h(UI.Caption, null, "Zero-runtime build"));
    case "Caption":
      return h(UI.Figure, null, h(UI.Caption, { ...props }, props.children ?? "Figure 1. Stream coalescing"));
    case "Image":
      return h(UI.Image, { src: `${prefix}preview-sample.png`, alt: "Vespoli Carbon Slate swatch", rounded: "md", ...props });
    case "Paragraph":
      return h(UI.Paragraph, { ...props }, props.children ?? "Four zero-runtime modules in one stack.");
    case "Quote":
      return h(UI.Quote, { ...props }, props.children ?? "1 JSX tag = 1 honest native HTML element.");
    case "Text":
      return h(UI.Text, { mono: true, ...props }, props.children ?? "0ms CSS generation");
    case "CanvasStage":
      return h(UI.CanvasStage, { width: 180, height: 64, role: "img", "aria-label": "Telemetry waveform canvas", ...props },
        "OffscreenCanvas telemetry stage");
    case "HeatmapCanvas":
      return h(UI.HeatmapCanvas, { width: 180, height: 64, role: "img", "aria-label": "Latency heatmap canvas", ...props },
        "OffscreenCanvas heatmap");
    case "RangeBar":
      return h(UI.RangeBar, { width: 180, height: 32, role: "img", "aria-label": "Percentile range bar", ...props },
        "Distribution range bar");

    case "Dialog":
      return interactive
        ? h("div", { className: "docs-dialog-demo" },
          h(UI.Button, { type: "button", variant: "secondary", id: "ref-open-dialog" }, "Open native Dialog"),
          h(UI.Dialog, { open: false, id: "ref-dialog-el", "aria-labelledby": "ref-dialog-title", ...props },
            h(UI.Heading, { level: 3, id: "ref-dialog-title" }, "Top-layer Dialog"),
            h(UI.Paragraph, null, "Synchronized via showModal() with zero portal wrappers."),
            h(UI.Button, { type: "button", variant: "primary", id: "ref-close-dialog" }, "Close")))
        : h(UI.Card, { padding: "sm" },
          h(UI.Badge, { tone: "accent" }, "<dialog> top-layer"),
          h(UI.Text, { size: "sm" }, " showModal() + backdrop"));
    case "Inspector":
      return interactive
        ? h("div", { className: "docs-dialog-demo" },
          h(UI.Button, { type: "button", variant: "secondary", id: "ref-open-dialog" }, "Open Inspector drawer"),
          h(UI.Inspector, { open: false, drawer: "right", id: "ref-dialog-el", "aria-labelledby": "ref-inspector-title", ...props },
            h(UI.Heading, { level: 3, id: "ref-inspector-title" }, "Node Inspector"),
            h(UI.Paragraph, null, "Top-layer drawer surface for telemetry inspection."),
            h(UI.Button, { type: "button", variant: "primary", id: "ref-close-dialog" }, "Close")))
        : h(UI.Card, { padding: "sm" },
          h(UI.Badge, { tone: "accent" }, "Inspector drawer"),
          h(UI.Text, { size: "sm" }, " Slide-over top layer"));
    case "Popover":
      return h(UI.Popover, { open: true, ...props }, props.children ?? "Popover top-layer hint");
    case "Tooltip":
      return h(UI.Tooltip, { open: true, ...props }, props.children ?? "0 B style runtime");

    case "Breadcrumbs":
      return h(UI.Breadcrumbs, { "aria-label": "Preview trail", ...props },
        h(UI.Crumb, { href: "#main", tabIndex }, "Docs"),
        h(UI.Crumb, { current: true }, "UI"));
    case "Crumb":
      return h(UI.Breadcrumbs, { "aria-label": "Crumb preview" },
        h(UI.Crumb, { current: true, ...props }, props.children ?? "Compiler"));
    case "Link":
      return h(UI.Link, { href: "#main", tabIndex, ...props }, props.children ?? "Inspect architecture");
    case "Pagination":
      return h(UI.Pagination, { "aria-label": "Preview pages", hasPrev: false, hasNext: true, summary: "1-20 of 104", ...props },
        h(UI.Button, { type: "button", compact: true, variant: "secondary", tabIndex }, "Prev"),
        h(UI.Button, { type: "button", compact: true, variant: "secondary", tabIndex }, "Next"));
    case "Tabs":
      return h(UI.Tabs, { "aria-label": "Preview tabs", ...props },
        h(UI.Tab, { type: "button", active: true, tabIndex }, "UI"),
        h(UI.Tab, { type: "button", tabIndex }, "State"),
        h(UI.Tab, { type: "button", tabIndex }, "Router"));
    case "Tab":
      return h(UI.Tabs, { "aria-label": "Tab preview" },
        h(UI.Tab, { type: "button", active: true, tabIndex, ...props }, props.children ?? "Compiler"));
    case "TabPanel":
      return h(UI.TabPanel, { ...props }, props.children ?? "Active tab panel content.");

    case "Alert":
      return h(UI.Alert, { severity: "info", ...props }, props.children ?? "Coalesced stream bundle cached.");
    case "AlertBanner":
      return h(UI.AlertBanner, { severity: "info", ...props }, props.children ?? "Zero runtime CSS verified.");
    case "Badge":
      return h(UI.Badge, { tone: "success", ...props }, props.children ?? "0 B runtime");
    case "ErrorPanel":
      return h(UI.ErrorPanel, { ...props }, h(UI.Text, null, "Retry attestation check."));
    case "Icon":
      return h(UI.Toolbar, null,
        h(UI.Icon, { name: "check", ...props }),
        h(UI.Icon, { name: "terminal" }),
        h(UI.Icon, { name: "chevron-right" }));
    case "MetricItem":
      return h(UI.MetricItem, { trend: "up", ...props },
        h(UI.Text, { size: "sm", tone: "muted" }, "Gzip"),
        " ",
        h(UI.Text, { weight: "bold", mono: true }, "946 B"));
    case "Metrics":
      return h(UI.Metrics, { ...props },
        h(UI.MetricItem, { trend: "up" }, h(UI.Text, { mono: true }, "0ms CSS")),
        h(UI.MetricItem, null, h(UI.Text, { mono: true }, "104 UI")));
    case "Notice":
      return h(UI.Notice, { severity: "warn", ...props }, props.children ?? "Strict CSP enforced.");
    case "PendingSurface":
      return h(UI.PendingSurface, { "aria-busy": "true", ...props }, h(UI.Text, null, "Streaming chunks..."));
    case "Progress":
      return h(UI.Progress, { value: 78, max: 100, tone: "success", "aria-label": "Hydration progress", ...props });
    case "ProofBadge":
      return h(UI.ProofBadge, { tone: "success", verified: true, ...props }, props.children ?? "SHA-256 verified");
    case "Skeleton":
      return h(UI.Skeleton, { shape: "line", ...props }, "Loading row");

    case "Card":
      return h(UI.Card, { padding: "sm", ...props }, h(UI.Text, null, "Card surface"));
    case "Container":
      return h(UI.Container, { ...props }, h(UI.Badge, { tone: "neutral" }, "Container max-w"));
    case "Row":
      return h(UI.Row, { gutter: 2, ...props },
        h(UI.Col, { xs: 6 }, h(UI.Badge, { tone: "accent" }, "Col 6")),
        h(UI.Col, { xs: 6 }, h(UI.Badge, { tone: "success" }, "Col 6")));
    case "Col":
      return h(UI.Row, { gutter: 2 },
        h(UI.Col, { xs: 12, ...props }, h(UI.Badge, { tone: "neutral" }, "12-col Grid Track")));
    case "Grid":
      return h(UI.Grid, { columns: 2, gap: "sm", ...props },
        h(UI.Badge, { tone: "neutral" }, "A"),
        h(UI.Badge, { tone: "neutral" }, "B"));
    case "Stack":
      return h(UI.Stack, { gap: 2, ...props },
        h(UI.Badge, { tone: "neutral" }, "Stack 1"),
        h(UI.Badge, { tone: "accent" }, "Stack 2"));
    case "SplitView":
      return h(UI.SplitView, { ratio: "50-50", ...props },
        h(UI.Badge, { tone: "neutral" }, "Left"),
        h(UI.Badge, { tone: "success" }, "Right"));
    case "Toolbar":
      return h(UI.Toolbar, { gap: 2, ...props },
        h(UI.Button, { type: "button", compact: true, variant: "primary", tabIndex }, "Run"),
        h(UI.Button, { type: "button", compact: true, variant: "quiet", tabIndex }, "Reset"));
    case "Divider":
      return h(UI.Divider, { ...props });
    case "Heading": {
      const safeLevel = Number(props.level) === 1 ? 2 : (props.level ?? 3);
      return h(UI.Heading, { size: "md", ...props, level: safeLevel }, props.children ?? "Vespoli Stack");
    }
    case "Shell":
      return h(UI.Shell, { ...props }, h(UI.Text, { size: "sm" }, "Shell Frame"));
    case "Spacer":
      return h(UI.Toolbar, null,
        h(UI.Badge, { tone: "neutral" }, "Start"),
        h(UI.Spacer, { grow: true, ...props }),
        h(UI.Badge, { tone: "success" }, "End"));
    default: {
      const Comp = UI[name];
      if (!Comp) return h(UI.Badge, { tone: "neutral" }, name);
      return h(Comp, { ...props }, name);
    }
  }
}

export function renderComponentPreview(name, options = {}) {
  const { props = {}, prefix = "../", keyPrefix = "p", interactive = false } = options;
  return renderInContext(name, props, { prefix, keyPrefix, interactive });
}

export function renderVariantShowcase(name, record, prefix = "../") {
  const cells = [];
  for (const variant of record.variants ?? []) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(variant.name)) continue;
    if (!Array.isArray(variant.modifierClasses) || variant.modifierClasses.length === 0) continue;
    const isBool = variant.values.length === 2 && variant.values.includes("true") && variant.values.includes("false");
    if (isBool) {
      cells.push({
        label: variant.name,
        node: renderInContext(name, { [variant.name]: true }, { prefix, keyPrefix: `v-${variant.name}`, interactive: false })
      });
    } else {
      for (const val of variant.values.slice(0, 6)) {
        if (!/^[A-Za-z0-9_-]+$/.test(val)) continue;
        const parsed = /^\d+$/.test(val) ? Number(val) : val;
        cells.push({
          label: `${variant.name}="${val}"`,
          node: renderInContext(name, { [variant.name]: parsed }, { prefix, keyPrefix: `v-${variant.name}-${val}`, interactive: false })
        });
      }
    }
  }
  return cells.slice(0, 8);
}

// Generate a tiny deterministic 32x24 solid Carbon Slate + Ice Blue stripe PNG (zero external deps, zero SVG).
export function buildSamplePngBytes() {
  const width = 32;
  const height = 24;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const isStripe = (x + y) % 10 < 2;
      raw[px] = isStripe ? 0x60 : 0x12;
      raw[px + 1] = isStripe ? 0xa5 : 0x17;
      raw[px + 2] = isStripe ? 0xfa : 0x20;
      raw[px + 3] = 0xff;
    }
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  function computeCrc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function encodePngChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(computeCrc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }
  // Uncompressed zlib stored blocks (deterministic across all platforms/zlib versions!)
  const blocks = [];
  const adlerMod = 65521;
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < raw.length; i++) {
    s1 = (s1 + raw[i]) % adlerMod;
    s2 = (s2 + s1) % adlerMod;
  }
  const hdr = Buffer.from([0x78, 0x01]);
  const bHeader = Buffer.alloc(5);
  bHeader[0] = 0x01; // final stored block
  bHeader.writeUInt16LE(raw.length, 1);
  bHeader.writeUInt16LE(raw.length ^ 0xffff, 3);
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE(((s2 << 16) | s1) >>> 0, 0);
  blocks.push(hdr, bHeader, raw, adler);
  const idat = Buffer.concat(blocks);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, encodePngChunk("IHDR", ihdr), encodePngChunk("IDAT", idat), encodePngChunk("IEND", Buffer.alloc(0))]);
}

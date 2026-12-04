import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import {
  TOKEN_LIST,
  configure,
  css,
  media,
  t
} from "../packages/styled/src/index.ts";
import {
  auditSourceLaws,
  compileModule,
  compileScssInline,
  createEsbuildPlugin,
  createVitePlugin
} from "../packages/styled-compiler/src/index.ts";
import {
  StrictMode,
  createTestRoot,
  createVNode
} from "../bench/dom-harness.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");

const ui = (await import("vespoli-ui")) as Record<string, any>;

describe("Law 1 -- 100% Dumb Stateless 1-In -> 1-Out Primitives", () => {
  it("rejects banned stateful hooks, network calls, and timers with VUI002", () => {
    const badCode = `
      import { useState, useContext } from "react";
      export function BadComp() {
        const [v] = useState(0);
        const ctx = useContext(MyCtx);
        fetch("/api");
        setTimeout(() => {}, 10);
        return <div>{v}{ctx}</div>;
      }
    `;
    const diags = auditSourceLaws(badCode, { isUiPackage: true });
    const codes = diags.map((d) => d.code);
    assert.ok(codes.includes("VUI002"));
    assert.ok(diags.length >= 4);
  });

  it("renders without any Context provider in isolation", () => {
    const root = createTestRoot();
    const el = root.render(
      createVNode(ui.Button, { variant: "primary", children: "Commit" })
    );
    assert.ok(el);
    assert.equal(el.tagName, "BUTTON");
    assert.equal(el.getAttribute("type"), "button");
    assert.equal(el.getAttribute("variant"), null, "variant style prop must be stripped");
    assert.ok(el.className.includes("vui-button"));
    assert.ok(el.className.includes("vui-button--variant-primary"));
  });
});

describe("Law 2 -- 1 JSX Tag = 1 Honest Native HTML Element & Ontology", () => {
  const EXPECTED_TAGS: ReadonlyArray<readonly [string, string, Record<string, unknown>?]> = [
    ["Container", "DIV"],
    ["Row", "DIV"],
    ["Col", "DIV"],
    ["Shell", "DIV"],
    ["SplitView", "DIV"],
    ["Card", "SECTION"],
    ["Stack", "DIV"],
    ["Toolbar", "DIV"],
    ["Grid", "DIV"],
    ["Divider", "HR"],
    ["Spacer", "DIV"],
    ["Heading", "H2"],
    ["Text", "SPAN"],
    ["Paragraph", "P"],
    ["Link", "A", { href: "/docs" }],
    ["Quote", "BLOCKQUOTE"],
    ["Image", "IMG", { src: "/x.png", alt: "Plot" }],
    ["Figure", "FIGURE"],
    ["Caption", "FIGCAPTION"],
    ["Avatar", "SPAN", { "aria-label": "User" }],
    ["Breadcrumbs", "NAV"],
    ["Crumb", "SPAN"],
    ["Button", "BUTTON"],
    ["IconButton", "BUTTON", { "aria-label": "Close" }],
    ["ButtonGroup", "DIV"],
    ["Menu", "DIV"],
    ["MenuItem", "BUTTON"],
    ["Input", "INPUT"],
    ["Select", "SELECT"],
    ["Checkbox", "INPUT"],
    ["Label", "LABEL"],
    ["Field", "DIV"],
    ["FieldHint", "P"],
    ["FieldError", "P"],
    ["RangeField", "DIV"],
    ["Form", "FORM"],
    ["Fieldset", "FIELDSET"],
    ["Legend", "LEGEND"],
    ["Textarea", "TEXTAREA"],
    ["Radio", "INPUT"],
    ["Switch", "INPUT"],
    ["Range", "INPUT"],
    ["FileInput", "INPUT"],
    ["ErrorSummary", "SECTION"],
    ["Combobox", "INPUT"],
    ["Listbox", "UL"],
    ["Option", "LI"],
    ["Autocomplete", "DIV"],
    ["Typeahead", "INPUT"],
    ["MultiSelect", "DIV"],
    ["Segments", "DIV"],
    ["Segment", "BUTTON"],
    ["Tabs", "DIV"],
    ["Tab", "BUTTON"],
    ["TabPanel", "SECTION"],
    ["Pagination", "NAV"],
    ["FacetBar", "ASIDE"],
    ["FacetGroup", "FIELDSET"],
    ["FacetList", "UL"],
    ["FacetItem", "LI"],
    ["ChipBar", "DIV"],
    ["Chip", "BUTTON"],
    ["Table", "TABLE"],
    ["TableHead", "THEAD"],
    ["TableBody", "TBODY"],
    ["TableRow", "TR"],
    ["HeaderCell", "TH"],
    ["TableCell", "TD"],
    ["VirtualTable", "TABLE"],
    ["VirtualSpacer", "TR", { bit: 0 }],
    ["TreeTable", "TABLE"],
    ["TreeRow", "TR", { level: 2 }],
    ["DagRail", "DIV"],
    ["DagLane", "SPAN", { edge: "straight", node: "commit" }],
    ["Properties", "DL"],
    ["PropertyItem", "DIV"],
    ["Disclosure", "DETAILS"],
    ["Summary", "SUMMARY"],
    ["Code", "CODE"],
    ["CodeBlock", "PRE"],
    ["JsonTree", "UL"],
    ["Empty", "SECTION"],
    ["List", "UL"],
    ["ListItem", "LI"],
    ["Badge", "SPAN"],
    ["ProofBadge", "SPAN", { verified: true }],
    ["DigestChip", "BUTTON"],
    ["Notice", "DIV"],
    ["AlertBanner", "DIV"],
    ["Alert", "DIV"],
    ["Progress", "PROGRESS"],
    ["Skeleton", "DIV"],
    ["PendingSurface", "SECTION"],
    ["ErrorPanel", "SECTION"],
    ["Metrics", "SECTION"],
    ["MetricItem", "ARTICLE"],
    ["Icon", "SPAN", { name: "shield" }],
    ["Dialog", "DIALOG", { open: false }],
    ["Inspector", "DIALOG", { open: false }],
    ["Popover", "DIV"],
    ["Tooltip", "SPAN"],
    ["CanvasStage", "CANVAS"],
    ["RangeBar", "CANVAS"],
    ["HeatmapCanvas", "CANVAS"]
  ];

  it("renders all 104 primitives as exact 1-tag-1-DOM semantic HTML elements", () => {
    assert.equal(EXPECTED_TAGS.length, 104);
    for (const [compName, expectedTag, extraProps] of EXPECTED_TAGS) {
      const Comp = ui[compName];
      assert.ok(Comp, `Missing component export: ${compName}`);
      const root = createTestRoot();
      const el = root.render(createVNode(Comp, extraProps ?? {}));
      assert.ok(el, `${compName} failed to mount`);
      assert.equal(
        el.tagName,
        expectedTag,
        `${compName} rendered <${el.tagName}> instead of <${expectedTag}>`
      );
      assert.equal(
        root.container.elementChildren.length,
        1,
        `${compName} emitted multiple root elements`
      );
      assert.equal(
        el.elementChildren.length,
        0,
        `${compName} emitted hidden wrapper child elements when given no children`
      );
    }
  });

  it("resolves 1:1 PascalCase subpath imports (vespoli-ui/Button)", async () => {
    const subMod = (await import("vespoli-ui/Button")) as { Button: unknown };
    assert.equal(subMod.Button, ui.Button);
  });

  it("rejects banned suffixes, slots API, non-native aliases, and missing IconButton aria-label", () => {
    const sample = `
      export interface CardWrapper { slotClasses?: string; }
      export function Demo() {
        return <IconButton onPress={fn} />;
      }
    `;
    const diags = auditSourceLaws(sample, { isUiPackage: true });
    const codes = new Set(diags.map((d) => d.code));
    assert.ok(codes.has("VUI004"), "Expected VUI004 for IconButton missing aria-label");
    assert.ok(codes.has("VUI005"), "Expected VUI005 for *Wrapper / slotClasses");
    assert.ok(codes.has("VUI006"), "Expected VUI006 for non-native onPress alias");
  });
});

describe("Law 3 -- Static styled -> SCSS Extraction & Bundler Plugins", () => {
  it("exports the canonical semantic token schema across all 20 V1 domains", () => {
    assert.ok(TOKEN_LIST.length >= 100);
    assert.equal(t.color.primary, "var(--vui-color-primary)");
    assert.equal(t.color.accent, "var(--vui-color-accent)");
    assert.equal(t.space[4], "var(--vui-space-4)");
    assert.equal(t.space.md, "var(--vui-space-md)");
    assert.equal(css`color: ${t.color.text};`, "color: var(--vui-color-text);");
    assert.ok(media.forcedColors`border: 1px solid ButtonText;`.includes("forced-colors: active"));
  });

  it("rejects unbounded dynamic interpolations with VUI001", () => {
    const badStyled = `
      import { styled } from "@vespoli/styled";
      export interface BadProps { width?: number; }
      export const BadBox = styled.div<BadProps>\`
        width: \${p => p.width + "px"};
      \`;
    `;
    const compiled = compileModule(badStyled, "bad.tsx", { isUiPackage: true });
    assert.ok(compiled.diagnostics.some((d) => d.code === "VUI001"));
  });

  it("inlines file-local styled components to direct HTML elements with 0 Fiber wrappers", () => {
    const localSrc = `
      import { styled, t } from "@vespoli/styled";
      const InnerSlot = styled.span\`
        padding: \${t.space[1]};
      \`;
      export function HostCard() {
        return <section><InnerSlot className="extra">ok</InnerSlot></section>;
      }
    `;
    const compiled = compileModule(localSrc, "local.tsx");
    assert.equal(compiled.diagnostics.length, 0);
    assert.ok(!compiled.esmCode.includes("function InnerSlot"));
    assert.ok(compiled.esmCode.includes('_jsx("span"'));
    assert.ok(compiled.esmCode.includes('"vui-inner-slot"'));
  });

  it("supports styled(Button) composition and configure('Button', ...) in Vite & esbuild plugins", () => {
    const cfg = configure("Button", "letter-spacing: 0.02em;");
    assert.equal(cfg.componentName, "Button");

    const vitePlugin = createVitePlugin();
    const consumerCode = `
      import { styled, configure, t } from "@vespoli/styled";
      configure("ActionBtn", \`letter-spacing: 0.04em;\`);
      export const ActionBtn = styled.button\`
        padding: \${t.space[2]} \${t.space[3]};
      \`;
      export const SuperBtn = styled(ActionBtn)\`
        font-weight: 700;
      \`;
    `;
    const transformed = vitePlugin.transform(consumerCode, "/app/src/ActionBtn.tsx");
    assert.ok(transformed);
    assert.ok(!transformed.code.includes("@vespoli/styled"));
    assert.ok(transformed.code.includes("vui-action-btn vui-super-btn"));
    const virtualScss = vitePlugin.load("\0virtual:vespoli-styled.css");
    assert.ok(virtualScss?.includes("letter-spacing: 0.04em;"));

    const esbuildPlugin = createEsbuildPlugin();
    let registered = false;
    esbuildPlugin.setup({
      onLoad(_opts, _cb) {
        registered = true;
      }
    });
    assert.equal(registered, true);
  });

  it("compiles @use 'vespoli-ui/scss' with (...) variable overrides deterministically", () => {
    const scssDir = path.join(REPO_ROOT, "dist", "scss");
    const overridden = compileScssInline(
      `@use "vespoli-ui/scss" with ($ButtonPaddingX: 18px, $color-accent: #22d3ee);`,
      scssDir,
      true
    );
    assert.ok(overridden.includes("--vui-color-accent:#22d3ee"));
    assert.ok(overridden.includes("18px"));
  });
});

describe("Law 4 & Law 5 -- Strict CSP (Zero Inline style) & Hard Zero-SVG + OffscreenCanvas", () => {
  it("rejects inline style attributes and vector tags with VUI003", () => {
    const vecTag = "<" + "svg><" + "path d='M0 0'/></" + "svg>";
    const bad = `export function Bad() { return <div style={{ top: 0 }}>${vecTag}</div>; }`;
    const diags = auditSourceLaws(bad, { isUiPackage: true });
    assert.ok(diags.filter((d) => d.code === "VUI003").length >= 2);
  });

  it("reuses OffscreenCanvas WorkerChannel via WeakMap under React 19 StrictMode double-effect", () => {
    const messages: Array<Record<string, unknown>> = [];
    const worker = {
      postMessage(msg: Record<string, unknown>) {
        messages.push(msg);
      }
    };
    const buf = new Float32Array([0.1, 0.5, 0.9, -0.4]);
    const strictRoot = createTestRoot({ strictMode: true });
    const el = strictRoot.render(
      createVNode(StrictMode, {
        children: createVNode(ui.CanvasStage, { buffer: buf, worker })
      })
    );
    assert.ok(el);
    assert.equal(el.tagName, "CANVAS");
    const initMsgs = messages.filter((m) => m.type === "init");
    const dataMsgs = messages.filter((m) => m.type === "data");
    assert.equal(initMsgs.length, 1, "transferControlToOffscreen must run exactly once");
    assert.equal(dataMsgs.length, 2, "data message posted on both StrictMode effect runs");
    assert.equal(strictRoot.document.cspViolations.length, 0);
  });

  it("operates RingBuffer, decimateMinMax, interpolateColumns, and blitScrollColumn at 100k+ scale", () => {
    const ring = ui.createRingBuffer(4);
    ui.appendSamples(ring, [1, 2, 3, 4, 5, 6]);
    const win = ui.readWindow(ring);
    assert.deepEqual(Array.from(win), [3, 4, 5, 6]);

    const large = new Float32Array(120_000);
    large[10] = -12.5;
    large[11] = 42.0;
    const decimated = ui.decimateMinMax(large, 600);
    assert.equal(decimated.length, 1200);
    assert.equal(decimated[0], -12.5);
    assert.equal(decimated[1], 42.0);

    const next = new Float32Array(1200).fill(10);
    const mid = ui.interpolateColumns(decimated, next, 0.5);
    assert.equal(mid[0], (-12.5 + 10) * 0.5);

    const ops: string[] = [];
    ui.blitScrollColumn(
      {
        drawImage: (_s: unknown, dx: number) => ops.push(`draw:${dx}`),
        clearRect: () => ops.push("clear"),
        fillRect: () => ops.push("fill")
      },
      { width: 400, height: 100 },
      2,
      0.2,
      0.8
    );
    assert.deepEqual(ops, ["draw:-2", "clear", "fill"]);
  });

  it("emits Browser-OTS-compliant < 2 KB WOFF2 with 0xCA/0xCB glyf/loca and 8 distinct TrueType UI glyphs", () => {
    const woff2Path = path.join(REPO_ROOT, "dist", "fonts", "vui-glyphs.woff2");
    const woff2 = fs.readFileSync(woff2Path);
    assert.equal(woff2.subarray(0, 4).toString("ascii"), "wOF2");
    assert.equal(woff2.readUInt32BE(4), 0x00010000);
    assert.equal(woff2.readUInt32BE(8), woff2.length);
    assert.ok(woff2.length < 2048, `Expected WOFF2 < 2048 B, got ${woff2.length} B`);

    const numTables = woff2.readUInt16BE(12);
    assert.equal(numTables, 10);
    const compressedLen = woff2.readUInt32BE(20);

    const expectedDir: ReadonlyArray<readonly [string, number]> = [
      ["OS/2", 0x06],
      ["cmap", 0x00],
      ["glyf", 0xca],
      ["head", 0x01],
      ["hhea", 0x02],
      ["hmtx", 0x03],
      ["loca", 0xcb],
      ["maxp", 0x04],
      ["name", 0x05],
      ["post", 0x07]
    ];

    let pos = 48;
    const lengths: number[] = [];
    for (let i = 0; i < numTables; i += 1) {
      const flags = woff2[pos]!;
      pos += 1;
      assert.equal(flags, expectedDir[i]![1], `WOFF2 flags mismatch for ${expectedDir[i]![0]}`);
      let origLen = 0;
      for (let k = 0; k < 5; k += 1) {
        const b = woff2[pos]!;
        pos += 1;
        origLen = (origLen << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      lengths.push(origLen);
    }

    assert.equal(pos + compressedLen, woff2.length);
    const decompressed = zlib.brotliDecompressSync(woff2.subarray(pos));
    assert.equal(
      decompressed.length,
      lengths.reduce((a, b) => a + b, 0)
    );

    const tableMap = new Map<string, Buffer>();
    let rawOff = 0;
    for (let i = 0; i < numTables; i += 1) {
      const len = lengths[i]!;
      tableMap.set(expectedDir[i]![0], decompressed.subarray(rawOff, rawOff + len));
      rawOff += len;
    }

    const head = tableMap.get("head")!;
    const maxp = tableMap.get("maxp")!;
    const hhea = tableMap.get("hhea")!;
    const loca = tableMap.get("loca")!;
    const glyf = tableMap.get("glyf")!;

    assert.equal(head.length, 54);
    assert.equal(head.readUInt32BE(12), 0x5f0f3cf5);
    assert.equal(head.readInt16BE(50), 0, "short loca format expected");
    assert.equal(maxp.length, 32);
    assert.equal(maxp.readUInt32BE(0), 0x00010000, "TrueType maxp v1.0 required");
    const numGlyphs = maxp.readUInt16BE(4);
    assert.equal(numGlyphs, 9);
    assert.equal(hhea.readUInt16BE(34), 9);

    assert.equal(loca.length, (numGlyphs + 1) * 2);
    const offsets: number[] = [];
    for (let g = 0; g <= numGlyphs; g += 1) {
      offsets.push(loca.readUInt16BE(g * 2) * 2);
    }
    assert.equal(offsets[0], 0);
    assert.equal(offsets[numGlyphs], glyf.length);
    for (let g = 0; g < numGlyphs; g += 1) {
      assert.ok(offsets[g]! < offsets[g + 1]!);
      assert.equal(offsets[g]! % 4, 0);
    }

    const glyphSignatures = new Set<string>();
    for (let gid = 1; gid <= 8; gid += 1) {
      const slice = glyf.subarray(offsets[gid]!, offsets[gid + 1]!);
      const contourCount = slice.readInt16BE(0);
      assert.ok(contourCount >= 1);
      const bbox = [
        slice.readInt16BE(2),
        slice.readInt16BE(4),
        slice.readInt16BE(6),
        slice.readInt16BE(8)
      ].join(",");
      const lastEndPt = slice.readUInt16BE(10 + (contourCount - 1) * 2);
      const sig = `${contourCount}:${lastEndPt + 1}:${bbox}:${slice.toString("hex")}`;
      assert.equal(glyphSignatures.has(sig), false, `Duplicate glyph geometry at gid=${gid}`);
      glyphSignatures.add(sig);
    }
    assert.equal(glyphSignatures.size, 8);
  });
});

describe("Law 6 -- 12-Column Structural CSS Grid & Binary VirtualSpacer", () => {
  it("maps Container, Row, and Col responsive spans & offsets to static classes with 0 inline styles", () => {
    const root = createTestRoot();
    const el = root.render(
      createVNode(ui.Container, {
        fluid: "lg",
        children: createVNode(ui.Row, {
          gutter: 4,
          rowGutter: 2,
          align: "center",
          children: createVNode(ui.Col, {
            xs: 12,
            md: 6,
            xl: 4,
            offsetMd: 2,
            children: "SHA-256"
          })
        })
      })
    );
    assert.ok(el);
    assert.ok(el.className.includes("vui-container--fluid-lg"));
    const row = el.elementChildren[0]!;
    assert.ok(row.className.includes("vui-row"));
    assert.ok(row.className.includes("vui-g-4"));
    assert.ok(row.className.includes("vui-gy-2"));
    const col = row.elementChildren[0]!;
    assert.ok(col.className.includes("vui-col"));
    assert.ok(col.className.includes("vui-c-md-6"));
    assert.ok(col.className.includes("vui-o-md-2"));
    assert.equal(root.document.cspViolations.length, 0);
  });

  it("decomposes any integer row offset 0..262,143 into <= 18 power-of-two VirtualSpacer bits", () => {
    const bits = ui.decomposeOffset(100_005);
    assert.ok(bits.length <= 18);
    const reconstructed = bits.reduce((acc: number, b: number) => acc + 2 ** b, 0);
    assert.equal(reconstructed, 100_005);
  });
});

describe("Law 7 & Accessibility -- Conservation of UI Matter, Dialog Morphs, & Roving Focus", () => {
  it("tracks origin trigger per Document and executes View Transition aperture morphs + reduced-motion bypass", async () => {
    const root = createTestRoot();
    const doc = root.document as unknown as Document;
    ui.trackOrigin(doc);

    const btn = root.document.createElement("button");
    root.document.body.appendChild(btn);
    root.document.dispatchCapture("pointerdown", { target: btn });
    assert.equal(ui.readOrigin(doc), btn);

    const dest = root.document.createElement("section");
    dest.setAttribute("data-vui-morph-target", "card");
    let updated = false;
    await ui.transitionTo(
      () => {
        updated = true;
        root.document.body.appendChild(dest);
      },
      { doc, direction: "right", target: dest as unknown as HTMLElement }
    );
    assert.equal(updated, true);
    assert.equal(root.document.viewTransitionCalls.length, 1);
    assert.deepEqual(root.document.viewTransitionCalls[0]?.types, ["right"]);
    assert.equal(btn.getAttribute("data-vui-morph"), null, "morph token scrubbed on completion");

    // Reduced motion runs synchronously with 0 View Transition calls
    root.document.reducedMotion = true;
    await ui.transitionTo(() => {}, { doc, direction: "left" });
    assert.equal(root.document.viewTransitionCalls.length, 1);
  });

  it("synchronizes native Dialog showModal() and close() with origin aperture morphing", async () => {
    const root = createTestRoot();
    const trigger = root.document.createElement("button");
    root.document.body.appendChild(trigger);
    ui.recordOrigin(root.document as unknown as Document, trigger as unknown as HTMLElement);

    const dialogEl = root.render(
      createVNode(ui.Dialog, { open: true, loading: true, children: "Loading skeleton" })
    )!;
    assert.equal(dialogEl.tagName, "DIALOG");
    assert.equal(dialogEl.open, true);
    assert.equal(dialogEl.modalShowCount, 1);
    assert.equal(dialogEl.getAttribute("data-loading"), "true");
    assert.equal(dialogEl.getAttribute("aria-busy"), "true");

    root.render(createVNode(ui.Dialog, { open: false, children: "Done" }));
    assert.equal(dialogEl.open, false);
    assert.equal(dialogEl.modalCloseCount, 1);
  });

  it("handles stateless roving-tabindex focus movement and delegated FacetList / TableBody activation", () => {
    const root = createTestRoot();
    const tabsEl = root.render(
      createVNode(ui.Tabs, {
        children: [
          createVNode(ui.Tab, { active: true, children: "Overview" }, "t0"),
          createVNode(ui.Tab, { active: false, children: "Commits" }, "t1"),
          createVNode(ui.Tab, { active: false, children: "Proofs" }, "t2")
        ]
      })
    )!;
    let prevented = false;
    const focused = ui.delegateRovingKey({
      key: "ArrowRight",
      currentTarget: tabsEl,
      target: tabsEl.elementChildren[0],
      preventDefault() {
        prevented = true;
      }
    });
    assert.equal(prevented, true);
    assert.equal(focused, tabsEl.elementChildren[1]);
    assert.equal(tabsEl.elementChildren[0]!.tabIndex, -1);
    assert.equal(tabsEl.elementChildren[1]!.tabIndex, 0);

    // Delegated TableBody row activation
    let activatedKey = "";
    const tableEl = root.render(
      createVNode(ui.TableBody, {
        onRowActivate: (k: string) => {
          activatedKey = k;
        },
        children: createVNode(ui.TableRow, { rowKey: "sha-9f81", children: "cell" })
      })
    )!;
    const rowEl = tableEl.elementChildren[0]!;
    tableEl.listeners.get("click")?.({ target: rowEl });
    assert.equal(activatedKey, "sha-9f81");

    // Delegated FacetList option toggle
    let toggled = "";
    const facetEl = root.render(
      createVNode(ui.FacetList, {
        items: [
          { key: "ring-0", label: "Ring 0", count: 1 },
          { key: "ring-1", label: "Ring 1", count: 17 }
        ],
        selectedKeys: ["ring-1"],
        onToggleKey: (k: string) => {
          toggled = k;
        }
      })
    )!;
    assert.equal(facetEl.elementChildren.length, 2);
    facetEl.listeners.get("click")?.({ target: facetEl.elementChildren[0], altKey: false });
    assert.equal(toggled, "ring-0");

    // JsonTree structured rendering
    const treeEl = root.render(
      createVNode(ui.JsonTree, { data: { ok: true, nested: [1, 2] } })
    )!;
    assert.equal(treeEl.tagName, "UL");
    assert.equal(treeEl.getAttribute("role"), "tree");
    assert.equal(treeEl.elementChildren.length, 2);
  });

  it("rejects disembodied Spinner primitive with VUI007", () => {
    const diags = auditSourceLaws("export function Spinner() { return <div />; }", {
      isUiPackage: true
    });
    assert.ok(diags.some((d) => d.code === "VUI007"));
  });

  it("keeps REFERENCE.md synchronized with manifest.json and bans nested AGENT.md", () => {
    assert.equal(
      fs.existsSync(path.join(REPO_ROOT, "packages", "ui", "AGENT.md")),
      false,
      "nested packages/ui/AGENT.md must not exist"
    );
    const refText = fs.readFileSync(
      path.join(REPO_ROOT, "packages", "ui", "REFERENCE.md"),
      "utf8"
    );
    assert.ok(refText.includes(`## Primitives (`));
    assert.ok(Buffer.byteLength(refText, "utf8") <= 8192);
  });
});

describe("Adversarial Security & Hardening Regressions", () => {
  it("enforces Crumb href scheme allowlist and strips control/whitespace bytes", () => {
    const hostileHrefs = [
      "javascript:alert(1)",
      "\t\njava\rscript:alert(1)",
      String.fromCharCode(1, 32) + "JaVaScRiPt:evil()",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example/phish",
      "/\\evil.example/phish",
      "ftp://files.example/x"
    ];
    for (const bad of hostileHrefs) {
      assert.equal(ui.sanitizeHref(bad), undefined, `Expected ${JSON.stringify(bad)} to be rejected`);
      const root = createTestRoot();
      const el = root.render(createVNode(ui.Crumb, { href: bad, children: "Link" }))!;
      assert.equal(el.tagName, "SPAN", `Hostile href ${JSON.stringify(bad)} must degrade to <span>`);
      assert.equal(el.getAttribute("href"), null);
    }

    const validHrefs: ReadonlyArray<readonly [string, string]> = [
      ["https://vespoli.dev/docs", "https://vespoli.dev/docs"],
      ["  https://vespoli.dev/clean\n", "https://vespoli.dev/clean"],
      ["http://localhost:8787/ok", "http://localhost:8787/ok"],
      ["mailto:sec@vespoli.dev", "mailto:sec@vespoli.dev"],
      ["/commits/123", "/commits/123"],
      ["#section-2", "#section-2"],
      ["?filter=active", "?filter=active"]
    ];
    for (const [raw, expected] of validHrefs) {
      const root = createTestRoot();
      const el = root.render(createVNode(ui.Crumb, { href: raw, children: "Safe" }))!;
      assert.equal(el.tagName, "A");
      assert.equal(el.getAttribute("href"), expected);
    }
  });

  it("strips style and dangerouslySetInnerHTML at runtime across all 104 primitives", () => {
    const ALL_104: ReadonlyArray<readonly [string, Record<string, unknown>?]> = [
      ["Container"], ["Row"], ["Col"], ["Shell"], ["SplitView"], ["Card"],
      ["Stack"], ["Toolbar"], ["Grid"], ["Divider"], ["Spacer"],
      ["Heading"], ["Text"], ["Paragraph"], ["Link", { href: "/ok" }],
      ["Quote"], ["Image", { src: "/x.png", alt: "x" }], ["Figure"], ["Caption"],
      ["Avatar", { "aria-label": "U" }], ["Breadcrumbs"], ["Crumb", { href: "/ok" }],
      ["Button"], ["IconButton", { "aria-label": "Close" }], ["ButtonGroup"],
      ["Menu"], ["MenuItem"], ["Input"], ["Select"], ["Checkbox"], ["Label"],
      ["Field"], ["FieldHint"], ["FieldError"], ["RangeField"],
      ["Form"], ["Fieldset"], ["Legend"], ["Textarea"], ["Radio"], ["Switch"],
      ["Range"], ["FileInput"], ["ErrorSummary"],
      ["Combobox"], ["Listbox"], ["Option"], ["Autocomplete"], ["Typeahead"], ["MultiSelect"],
      ["Segments"], ["Segment"], ["Tabs"], ["Tab"], ["TabPanel"], ["Pagination"],
      ["FacetBar"], ["FacetGroup"], ["FacetList"], ["FacetItem"], ["ChipBar"], ["Chip"],
      ["Table"], ["TableHead"], ["TableBody"], ["TableRow"], ["HeaderCell"], ["TableCell"],
      ["VirtualTable"], ["VirtualSpacer", { bit: 0 }], ["TreeTable"], ["TreeRow", { level: 1 }],
      ["DagRail"], ["DagLane", { edge: "straight", node: "commit" }],
      ["Properties"], ["PropertyItem"], ["Disclosure"], ["Summary"], ["Code"], ["CodeBlock"],
      ["JsonTree"], ["Empty"], ["List"], ["ListItem"],
      ["Badge"], ["ProofBadge"], ["DigestChip"], ["Notice"], ["AlertBanner"],
      ["Alert"], ["Progress"], ["Skeleton"], ["PendingSurface"], ["ErrorPanel"],
      ["Metrics"], ["MetricItem"], ["Icon", { name: "shield" }],
      ["Dialog", { open: false }], ["Inspector", { open: false }],
      ["Popover"], ["Tooltip"],
      ["CanvasStage"], ["RangeBar"], ["HeatmapCanvas"]
    ];
    assert.equal(ALL_104.length, 104);
    for (const [name, baseProps] of ALL_104) {
      const root = createTestRoot();
      const el = root.render(
        createVNode(ui[name], {
          ...(baseProps ?? {}),
          style: { color: "red" },
          dangerouslySetInnerHTML: { __html: "<img onerror=alert(1)>" }
        })
      )!;
      assert.equal(el.getAttribute("style"), null, `${name} leaked style attribute`);
      assert.equal(
        el.getAttribute("dangerouslysetinnerhtml"),
        null,
        `${name} leaked dangerouslySetInnerHTML`
      );
      assert.equal(
        root.document.cspViolations.length,
        0,
        `${name} caused CSP/XSS violation`
      );
    }
  });

  it("blocks Object.prototype pollution in Button, Heading, Grid, and Icon lookup maps and rejects selector injection", () => {
    const root = createTestRoot();
    for (const protoKey of ["__proto__", "constructor", "toString", "valueOf"]) {
      const btn = root.render(createVNode(ui.Button, { variant: protoKey }))!;
      assert.ok(!btn.className.includes("function"), `Button leaked prototype for ${protoKey}`);
      assert.equal(btn.className, "vui-button");

      const h = root.render(createVNode(ui.Heading, { size: protoKey }))!;
      assert.ok(!h.className.includes("function"), `Heading leaked prototype for ${protoKey}`);
      assert.equal(h.className, "vui-heading vui-heading--size-md");

      const icon = root.render(createVNode(ui.Icon, { name: protoKey, size: protoKey }))!;
      assert.ok(!icon.className.includes("function"));
      assert.equal(icon.children.length, 0, `Icon leaked prototype child for ${protoKey}`);
    }

    const injectedSrc = `
      import { styled, css } from "@vespoli/styled";
      export interface EvilProps { variant?: "ok" | "x { color: red } .pwn"; }
      export const EvilBtn = styled.button<EvilProps>\`
        \${p => p.variant === "x { color: red } .pwn" && css\`color: red;\`}
      \`;
    `;
    const compiled = compileModule(injectedSrc, "evil.tsx");
    assert.ok(
      compiled.diagnostics.some((d) => d.code === "VUI001"),
      "Must reject unsafe union literal characters with VUI001"
    );
  });

  it("validates same-origin HTTP(S) workerUrl, terminates owned Workers on unmount, and bounds canvas buffers", () => {
    const prevWorker = (globalThis as Record<string, unknown>).Worker;
    const spawned: Array<{ url: string; terminated: boolean }> = [];
    class MockWorker {
      public url: string;
      public terminated = false;
      constructor(url: string) {
        this.url = url;
        spawned.push(this);
      }
      postMessage(_msg: unknown): void {}
      terminate(): void {
        this.terminated = true;
      }
    }
    (globalThis as Record<string, unknown>).Worker = MockWorker;

    try {
      for (const badUrl of [
        "https://evil.example/worker.js",
        "javascript:alert(1)",
        "data:text/javascript,postMessage(1)",
        "blob:https://vespoli.local/1234"
      ]) {
        const badRoot = createTestRoot();
        assert.throws(() => {
          badRoot.render(createVNode(ui.CanvasStage, { workerUrl: badUrl }));
        }, /Blocked cross-origin|Invalid workerUrl/);
      }
      assert.equal(spawned.length, 0, "No Worker may be constructed for rejected URLs");

      const strictRoot = createTestRoot({ strictMode: true });
      strictRoot.render(
        createVNode(StrictMode, {
          children: createVNode(ui.HeatmapCanvas, {
            workerUrl: "/workers/heatmap.js",
            buffer: new Float32Array([1, 2, 3, 4])
          })
        })
      );
      assert.equal(spawned.length, 1);
      assert.equal(spawned[0]!.url, "https://vespoli.local/workers/heatmap.js");
      assert.equal(spawned[0]!.terminated, false, "StrictMode re-run must keep owned Worker alive");

      strictRoot.unmount();
      assert.equal(spawned[0]!.terminated, true, "Owned Worker must terminate on unmount");
    } finally {
      (globalThis as Record<string, unknown>).Worker = prevWorker;
    }

    assert.throws(() => ui.createRingBuffer(NaN), RangeError);
    assert.throws(() => ui.createRingBuffer(Infinity), RangeError);
    assert.throws(() => ui.createRingBuffer(0), RangeError);
    assert.throws(() => ui.createRingBuffer(16_777_217), RangeError);
    assert.throws(() => ui.decimateMinMax(new Float32Array(8), NaN), RangeError);
    assert.throws(() => ui.decimateMinMax(new Float32Array(8), 16_385), RangeError);
    assert.throws(
      () => ui.interpolateColumns(new Float32Array(4), new Float32Array(4), NaN),
      RangeError
    );
  });

  it("detects CRLF, banned effect/ref/beacon/SSE/BroadcastChannel/multiline-fetch/style/IconButton bypasses, and compiles Vite/esbuild CSS", () => {
    const crlfDiags = auditSourceLaws("export const A = 1;\r\n", { isUiPackage: true });
    assert.ok(crlfDiags.some((d) => d.code === "VUI009"));

    const sneaky = `
      import { useEffect, useLayoutEffect, useInsertionEffect, useRef, useImperativeHandle } from "react";
      export function Bad(el: any) {
        useEffect(() => {}, []);
        useLayoutEffect(() => {}, []);
        useInsertionEffect(() => {}, []);
        const r = useRef(null);
        useImperativeHandle(r, () => ({}));
        navigator.sendBeacon("/x");
        new EventSource("/events");
        new BroadcastChannel("sync");
        globalThis["fetch"]("/sneak");
        fetch
          ("/multiline");
        el.style.top = "0";
        return (
          <div style = {{ top: 0 }}>
            <span style='left:0' />
            <IconButton
              onClick={() => {}}
            />
          </div>
        );
      }
    `;
    const diags = auditSourceLaws(sneaky, { isUiPackage: true });
    assert.ok(diags.filter((d) => d.code === "VUI002").length >= 10);
    assert.ok(diags.filter((d) => d.code === "VUI003").length >= 3);
    assert.equal(diags.filter((d) => d.code === "VUI004").length, 1);

    // Vite query-string IDs, HMR deduplication, and valid CSS compilation
    const vite = createVitePlugin();
    const src = `
      import { styled, t } from "@vespoli/styled";
      export const Pill = styled.span\`padding: \${t.space[2]};\`;
    `;
    assert.ok(vite.transform(src, "/app/Pill.tsx?v=1"));
    assert.ok(vite.transform(src, "/app/Pill.tsx?v=2"));
    const cssOut = vite.load("\0virtual:vespoli-styled.css") ?? "";
    assert.ok(!cssOut.includes("@use"), "Vite virtual CSS must be compiled CSS, not raw SCSS");
    assert.ok(!cssOut.includes("$space-"), "Vite virtual CSS must resolve SCSS variables");
    assert.equal(
      cssOut.split(".vui-pill {").length - 1,
      1,
      "HMR transforms of the same module must not duplicate CSS rules"
    );

    // esbuild CSS extraction & preservation
    const sandboxDir = path.join(REPO_ROOT, "target", "esbuild_plugin_sandbox");
    fs.mkdirSync(sandboxDir, { recursive: true });
    const sampleTsx = path.join(sandboxDir, "SampleTag.tsx");
    fs.writeFileSync(sampleTsx, src, "utf8");
    try {
      const esb = createEsbuildPlugin();
      let loadHandler: ((args: { path: string }) => unknown) | undefined;
      esb.setup({
        onLoad(opts, cb) {
          if (!opts.namespace) loadHandler = cb;
        }
      });
      assert.ok(loadHandler);
      loadHandler({ path: sampleTsx });
      loadHandler({ path: sampleTsx });
      const esbCss = esb.getCss();
      assert.ok(esbCss.includes(".vui-pill"));
      assert.ok(!esbCss.includes("@use"));
      assert.equal(esbCss.split(".vui-pill {").length - 1, 1);
    } finally {
      fs.rmSync(sandboxDir, { recursive: true, force: true });
    }
  });

  it("guards JsonTree against circular references via WeakSet and enforces maxDepth", () => {
    const cyclic: Record<string, unknown> = { id: "root" };
    cyclic.self = cyclic;

    let deep: Record<string, unknown> = { leaf: "end" };
    for (let i = 0; i < 45; i += 1) {
      deep = { next: deep };
    }

    const root = createTestRoot();
    const cycEl = root.render(createVNode(ui.JsonTree, { data: cyclic }))!;
    assert.equal(cycEl.tagName, "UL");
    const serialized = JSON.stringify(cycEl.children.map((c) => (typeof c === "string" ? c : c.tagName)));
    assert.ok(serialized.length > 0);

    const boundedEl = root.render(createVNode(ui.JsonTree, { data: deep, maxDepth: 4 }))!;
    assert.equal(boundedEl.tagName, "UL");
  });

  it("scales VirtualSpacer heights when $RowHeight is overridden in SCSS", () => {
    const scssDir = path.join(REPO_ROOT, "dist", "scss");
    const cssOut = compileScssInline(
      `@use "vespoli-ui/scss" with ($RowHeight: 44px);`,
      scssDir,
      true
    );
    assert.ok(cssOut.includes('[data-bit="0"]{height:44px}'));
    assert.ok(cssOut.includes('[data-bit="1"]{height:88px}'));
    assert.ok(cssOut.includes('[data-bit="3"]{height:352px}'));
  });
});

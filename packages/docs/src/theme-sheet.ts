import { THEME_PRESETS, fontFace, media, type ThemePreset } from "../../styled/src/index.ts";

export interface HostedVariableFontSpec {
  readonly family: string;
  readonly fileName: string;
  readonly weight: string;
  readonly style: "normal" | "italic";
}

/**
 * Generates pure static CSS for all 4 curated showcase themes (`verdant`, `editorial`,
 * `expressive`, `dense`) and optional self-hosted WOFF2 variable fonts directly from
 * TypeScript token definitions (zero authored .css or .scss source files).
 */
export function emitShowcaseThemeCss(
  hostedFonts: readonly HostedVariableFontSpec[] = []
): string {
  const blocks: string[] = [
    "/* Generated deterministically from @susanbdev/styled THEME_PRESETS -- DO NOT EDIT */"
  ];

  for (const font of hostedFonts) {
    const decl = fontFace({
      family: font.family,
      src: `url("./fonts/${font.fileName}") format("woff2")`,
      weight: font.weight,
      style: font.style,
      display: "swap"
    });
    blocks.push(decl.cssText);
  }

  if (hostedFonts.length > 0) {
    blocks.push(
      [
        ":root {",
        '  --vui-font-sans: "Instrument Sans Variable", ui-sans-serif, system-ui, -apple-system, sans-serif;',
        '  --vui-font-display: "Fraunces Variable", Georgia, Cambria, serif;',
        "}"
      ].join("\n")
    );
  }

  for (const preset of THEME_PRESETS) {
    const entries = Object.entries(preset.overrides);
    const lines: string[] = [
      `  color-scheme: ${preset.colorScheme};`
    ];
    for (const [cssVar, val] of entries) {
      lines.push(`  ${cssVar}: ${val};`);
    }
    if (preset.id === "editorial") {
      lines.push(
        '  --vui-font-heading: var(--vui-font-display, Georgia, serif);'
      );
    }
    blocks.push(
      `[data-vui-theme="${preset.id}"] {\n${lines.join("\n")}\n}`
    );
  }

  // Editorial headings adopt display serif cleanly via token cascade
  blocks.push(
    [
      '[data-vui-theme="editorial"] .vui-heading {',
      '  font-family: var(--vui-font-display, Georgia, Cambria, serif);',
      "  letter-spacing: -0.02em;",
      "}",
      ".vui-showcase-shell {",
      "  min-height: 100vh;",
      "  background: var(--vui-color-canvas);",
      "  color: var(--vui-color-text);",
      "  padding-bottom: var(--vui-space-12);",
      "}",
      ".vui-showcase-swatch-grid {",
      "  display: grid;",
      "  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));",
      "  gap: var(--vui-space-3);",
      "}",
      ".vui-showcase-swatch-chip {",
      "  height: 36px;",
      "  border-radius: var(--vui-radius-sm);",
      "  border: 1px solid var(--vui-color-border);",
      "}",
      ".vui-showcase-swatch-chip--primary { background: var(--vui-color-primary); }",
      ".vui-showcase-swatch-chip--accent { background: var(--vui-color-accent); }",
      ".vui-showcase-swatch-chip--surface { background: var(--vui-color-surface); }",
      ".vui-showcase-swatch-chip--raised { background: var(--vui-color-raised); }",
      ".vui-showcase-swatch-chip--danger { background: var(--vui-color-danger); }",
      ".vui-showcase-swatch-chip--warn { background: var(--vui-color-warn); }"
    ].join("\n")
  );

  // The showcase and documentation shells can each declare their own theme tokens.
  blocks.push(media.forcedColors`
    :root[data-vui-theme],
    .vui-showcase-shell[data-theme],
    .docs-shell[data-theme] {
      color-scheme: light dark;
      --vui-color-canvas: Canvas;
      --vui-color-text: CanvasText;
      --vui-color-inverse: Canvas;
      --vui-color-text-muted: CanvasText;
      --vui-color-muted: CanvasText;
      --vui-color-primary: LinkText;
      --vui-color-primary-hover: LinkText;
      --vui-color-success: CanvasText;
      --vui-color-warn: CanvasText;
      --vui-color-danger: CanvasText;
      --vui-color-focus: Highlight;
    }

    .vui-showcase-shell :is([aria-pressed="true"], [aria-selected="true"]) {
      text-decoration: underline;
    }
  `);

  return blocks.join("\n\n") + "\n";
}

export function findThemePreset(id: string): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0]!;
}

export function emitDocumentationCss(): string {
  return `
/* Static docs use ordinary document navigation. Component motion is independent. */
@view-transition { navigation: none; }
html, body {
  margin: 0;
  overflow-x: clip;
  background: #0b1410;
}
.docs-shell {
  display: block;
  min-height: 100dvh;
  overflow-x: clip;
  --docs-header-h: 64px;
  --docs-canvas: #0b1410;
  --docs-surface: #13201a;
  --docs-raised: #1a2c24;
  --docs-inset: #08100c;
  --docs-lime: #c4e456;
  --docs-lime-ink: #0b1410;
  --docs-lime-tint: rgba(196, 228, 86, 0.08);
  --docs-lime-border: rgba(196, 228, 86, 0.35);
  --docs-text: #edf3ec;
  --docs-muted: #9eb5a8;
  --docs-border: #22372c;
  --docs-border-strong: #375847;
  --docs-header-bg: rgba(11, 20, 16, 0.85);
  --docs-dot: rgba(196, 228, 86, 0.14);
  --vui-color-canvas: var(--docs-canvas);
  --vui-color-bg: var(--docs-canvas);
  --vui-color-surface: var(--docs-surface);
  --vui-color-raised: var(--docs-raised);
  --vui-color-inset: var(--docs-inset);
  --vui-color-text: var(--docs-text);
  --vui-color-text-muted: var(--docs-muted);
  --vui-color-muted: var(--docs-muted);
  --vui-color-border: var(--docs-border);
  --vui-color-border-strong: var(--docs-border-strong);
  --vui-color-accent: var(--docs-lime);
  --vui-color-on-accent: var(--docs-lime-ink);
  --vui-color-focus: var(--docs-lime);
  color-scheme: dark;
  background: var(--docs-canvas);
  color: var(--docs-text);
}
.docs-shell[data-theme="light"] {
  --docs-canvas: #f4f6f0;
  --docs-surface: #ffffff;
  --docs-raised: #ebefe4;
  --docs-inset: #e4eadc;
  --docs-lime: #22543d;
  --docs-lime-ink: #ffffff;
  --docs-lime-tint: rgba(34, 84, 61, 0.08);
  --docs-lime-border: rgba(34, 84, 61, 0.38);
  --docs-text: #102019;
  --docs-muted: #42594d;
  --docs-border: #cbd6c6;
  --docs-border-strong: #88a190;
  --docs-header-bg: rgba(244, 246, 240, 0.88);
  --docs-dot: rgba(34, 84, 61, 0.14);
  --vui-color-primary: #1f5a3e;
  --vui-color-primary-hover: #16442e;
  --vui-color-on-primary: #ffffff;
  color-scheme: light;
}
.docs-shell[data-theme="dark"] {
  --vui-color-primary: #c4e456;
  --vui-color-primary-hover: #d5ef7b;
  --vui-color-on-primary: #0b1410;
}
.docs-sr-only,
.docs-skip:not(:focus) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
.docs-skip:focus {
  position: fixed;
  top: 8px;
  left: 8px;
  z-index: 100;
  padding: 8px 12px;
  border-radius: var(--vui-radius-md);
  background: var(--docs-lime);
  color: var(--docs-lime-ink);
  font-weight: 700;
  text-decoration: none;
}

/* Sticky Top Navigation (Firefox and Chromium safe) */
.docs-header {
  position: sticky;
  top: 0;
  z-index: 50;
  width: 100%;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  background: var(--docs-header-bg);
  border-bottom: 1px solid var(--docs-border);
}
.docs-header-inner {
  max-width: 1480px;
  margin: 0 auto;
  padding: 10px 18px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
}
.docs-brand-group {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.docs-brand-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  text-decoration: none;
  color: var(--docs-text);
  font-weight: 700;
  letter-spacing: -0.02em;
}
.docs-brand-mark {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: var(--docs-lime);
  box-shadow: 0 0 0 2px var(--docs-lime-border);
  flex-shrink: 0;
}
.docs-brand-name {
  font-size: 1rem;
  color: var(--docs-text);
}
.docs-version-pill {
  font-family: var(--vui-font-mono);
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-lime-border);
  background: var(--docs-lime-tint);
  color: var(--docs-lime);
}
.docs-module-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.docs-module-pill {
  display: inline-flex;
  align-items: center;
  padding: 6px 11px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid transparent;
  font-size: 0.875rem;
  font-weight: 500;
  text-decoration: none;
  color: var(--docs-muted);
}
.docs-module-pill:hover {
  color: var(--docs-text);
  background: var(--docs-raised);
}
.docs-module-pill[aria-current] {
  color: var(--docs-lime);
  background: var(--docs-lime-tint);
  border-color: var(--docs-lime-border);
  font-weight: 700;
}
.docs-util-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.docs-util-btn,
.docs-drawer-btn,
.docs-drawer-close {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-surface);
  color: var(--docs-text);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
}
.docs-util-btn:hover,
.docs-drawer-btn:hover,
.docs-drawer-close:hover {
  background: var(--docs-raised);
  border-color: var(--docs-lime-border);
}
.docs-util-link {
  display: inline-flex;
  align-items: center;
  padding: 6px 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  font-size: 0.8125rem;
  font-weight: 600;
  text-decoration: none;
  color: var(--docs-text);
}
.docs-util-link:hover {
  border-color: var(--docs-lime-border);
  color: var(--docs-lime);
}
.docs-kbd {
  font-family: var(--vui-font-mono);
  font-size: 0.7rem;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-inset);
  color: var(--docs-muted);
}

/* 3-Column Documentation Layout Frame */
.docs-frame {
  max-width: 1480px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
.docs-frame--wide {
  max-width: 1180px;
  margin: 0 auto;
  padding: 24px;
  box-sizing: border-box;
}
.docs-drawer-btn {
  display: inline-flex;
}
.docs-sidebar {
  display: none;
  background: var(--docs-surface);
  border-right: 1px solid var(--docs-border);
  padding: 16px;
  min-width: 0;
}
.docs-shell[data-drawer-open="true"] .docs-sidebar {
  display: block;
  position: fixed;
  inset: 0 auto 0 0;
  width: min(290px, 88vw);
  max-height: 100dvh;
  overflow-y: auto;
  z-index: 80;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
}
.docs-sidebar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--docs-border);
}
.docs-sidebar-eyebrow {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--docs-muted);
}
.docs-sidebar-group {
  margin-bottom: 18px;
}
.docs-sidebar-title {
  margin: 0 0 6px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--docs-lime);
}
.docs-sidebar-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 2px;
}
.docs-sidebar-link {
  display: block;
  padding: 5px 9px;
  border-radius: var(--vui-radius-sm);
  font-size: 0.84rem;
  text-decoration: none;
  color: var(--docs-muted);
  overflow-wrap: anywhere;
}
.docs-sidebar-link:hover {
  color: var(--docs-text);
  background: var(--docs-raised);
}
.docs-sidebar-link[aria-current="page"] {
  color: var(--docs-lime);
  background: var(--docs-lime-tint);
  font-weight: 600;
}

/* Main Content & Sticky Right TOC */
.docs-main {
  min-width: 0;
  padding: 24px 16px 48px;
  overflow-wrap: anywhere;
  color: var(--docs-text);
}
.docs-main--wide {
  padding: 0 0 48px;
}
.docs-page-hero {
  display: grid;
  gap: 8px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--docs-border);
}
.docs-eyebrow {
  margin: 0;
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--docs-lime);
}
.docs-lead {
  margin: 0;
  font-size: 1.02rem;
  line-height: 1.55;
  color: var(--docs-muted);
  max-width: 74ch;
}
.docs-main h2[id],
.docs-main h3[id] {
  scroll-margin-top: 84px;
}
.docs-main pre {
  max-width: 100%;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--docs-inset);
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-md);
  padding: 14px;
}
.docs-main code {
  overflow-wrap: anywhere;
}
.docs-toc {
  display: none;
}
.docs-toc-inner {
  position: sticky;
  top: 76px;
  max-height: calc(100dvh - 96px);
  overflow-y: auto;
  padding: 16px 14px;
  border-left: 1px solid var(--docs-border);
}
.docs-toc-title {
  margin: 0 0 8px;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--docs-muted);
}
.docs-toc-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}
.docs-toc-item--sub {
  padding-left: 12px;
}
.docs-toc-link {
  display: block;
  padding: 3px 6px;
  border-left: 2px solid transparent;
  font-size: 0.8rem;
  text-decoration: none;
  color: var(--docs-muted);
}
.docs-toc-link:hover,
.docs-toc-link[data-active="true"] {
  color: var(--docs-lime);
  border-left-color: var(--docs-lime);
}
@media (min-width: 880px) {
  .docs-drawer-btn,
  .docs-sidebar-head {
    display: none;
  }
  .docs-frame--two,
  .docs-frame--three {
    grid-template-columns: 260px minmax(0, 1fr);
  }
  .docs-sidebar {
    display: block;
    position: sticky;
    top: 58px;
    height: calc(100dvh - 58px);
    overflow-y: auto;
    background: transparent;
  }
  .docs-main {
    padding: 28px 32px 64px;
  }
}
@media (min-width: 1200px) {
  .docs-frame--three {
    grid-template-columns: 260px minmax(0, 1fr) 200px;
  }
  .docs-toc {
    display: block;
  }
}

/* Cmd+K Search Dialog */
.docs-search-dialog {
  width: min(640px, calc(100vw - 24px));
  max-height: 80dvh;
  padding: 18px;
  border: 1px solid var(--docs-lime-border);
  border-radius: var(--vui-radius-lg);
  background: var(--docs-surface);
  color: var(--docs-text);
}
.docs-search-dialog::backdrop {
  background: rgba(5, 10, 8, 0.72);
  backdrop-filter: blur(4px);
}
.docs-search-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.docs-search-heading {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
}
.docs-search-input {
  width: 100%;
  box-sizing: border-box;
}
.docs-search-status {
  margin: 8px 0;
  font-size: 0.8rem;
  color: var(--docs-muted);
}
.docs-search-results {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 46dvh;
  overflow-y: auto;
  display: grid;
  gap: 4px;
}
.docs-search-item {
  display: grid;
  gap: 2px;
  padding: 8px 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid transparent;
  text-decoration: none;
  color: var(--docs-text);
}
.docs-search-item:hover,
.docs-search-item[data-active="true"] {
  background: var(--docs-lime-tint);
  border-color: var(--docs-lime-border);
}
.docs-search-item-title {
  font-weight: 600;
  font-size: 0.9rem;
}
.docs-search-item-meta {
  font-size: 0.78rem;
  color: var(--docs-muted);
}

/* Overview & Ecosystem Module Cards */
.docs-pillar-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
}
.docs-pillar-card {
  display: grid;
  gap: 10px;
  padding: 18px;
  border-radius: var(--vui-radius-lg);
  border: 1px solid var(--docs-border);
  background: var(--docs-surface);
  align-content: start;
}
.docs-pillar-card:hover {
  border-color: var(--docs-lime-border);
}
.docs-pillar-pkg {
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--docs-lime);
}
.docs-pillar-title {
  margin: 0;
  font-size: 1.08rem;
  font-weight: 700;
}
.docs-pillar-desc {
  margin: 0;
  font-size: 0.88rem;
  line-height: 1.5;
  color: var(--docs-muted);
}

/* Step 2: Visual Component Directory (/docs/ui/ and /docs/components/) */
.docs-filter-bar {
  position: sticky;
  top: 58px;
  z-index: 30;
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-lg);
  background: var(--docs-header-bg);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}
.docs-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.docs-filter-input {
  flex: 1 1 220px;
  min-width: 0;
}
.docs-filter-count {
  margin: 0;
  font-family: var(--vui-font-mono);
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  color: var(--docs-muted);
}
.docs-chip-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.docs-cat-chip {
  appearance: none;
  padding: 5px 10px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-surface);
  color: var(--docs-muted);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
}
.docs-cat-chip:hover {
  color: var(--docs-text);
  border-color: var(--docs-lime-border);
}
.docs-cat-chip[aria-pressed="true"] {
  background: var(--docs-lime);
  color: var(--docs-lime-ink);
  border-color: var(--docs-lime);
  font-weight: 700;
}
.docs-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}
.docs-comp-card {
  position: relative;
  display: grid;
  grid-template-rows: 140px 1fr;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-lg);
  background: var(--docs-surface);
  overflow: hidden;
}
.docs-comp-card[hidden] {
  display: none;
}
.docs-comp-card:hover,
.docs-comp-card:focus-within {
  border-color: var(--docs-lime-border);
}
.docs-card-stage {
  height: 140px;
  contain: layout paint;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  box-sizing: border-box;
  background-color: var(--docs-inset);
  background-image: radial-gradient(var(--docs-dot) 1px, transparent 1px);
  background-size: 14px 14px;
  border-bottom: 1px solid var(--docs-border);
}
.docs-card-stage-inner {
  max-width: 100%;
  max-height: 116px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  pointer-events: none;
}
.docs-card-stage .vui-table {
  font-size: 0.72rem;
}
.docs-card-stage .vui-shell {
  min-height: 64px;
  width: 180px;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-sm);
  padding: 6px;
}
.docs-card-stage .vui-canvas-stage,
.docs-card-stage canvas {
  max-width: 200px;
  max-height: 84px;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-sm);
  background: var(--docs-surface);
}
.docs-card-stage img {
  width: 48px;
  height: 36px;
  object-fit: cover;
  border: 1px solid var(--docs-border);
}
.docs-card-footer {
  padding: 12px 14px;
  display: grid;
  gap: 6px;
  align-content: start;
}
.docs-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.docs-comp-link {
  font-weight: 700;
  font-size: 0.95rem;
  color: var(--docs-text);
  text-decoration: none;
}
.docs-comp-link::after {
  content: "";
  position: absolute;
  inset: 0;
}
.docs-comp-link:hover {
  color: var(--docs-lime);
}
.docs-size-pill {
  font-family: var(--vui-font-mono);
  font-size: 0.72rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 2px 7px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-raised);
  color: var(--docs-lime);
  white-space: nowrap;
}
.docs-card-summary {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.45;
  color: var(--docs-muted);
}

/* Step 3: Live Interactive Reference Pages */
.docs-ref-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.docs-ref-stage-card {
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-lg);
  overflow: hidden;
  background: var(--docs-surface);
}
.docs-ref-stage-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--docs-border);
  background: var(--docs-raised);
}
.docs-ref-stage-surface {
  padding: 24px 18px;
  display: grid;
  gap: 18px;
  background-color: var(--docs-inset);
  background-image: radial-gradient(var(--docs-dot) 1px, transparent 1px);
  background-size: 16px 16px;
}
.docs-ref-stage-surface[data-theme="light"],
.docs-preview[data-theme="light"] {
  --docs-canvas: #f4f6f0;
  --docs-surface: #ffffff;
  --docs-raised: #ebefe4;
  --docs-inset: #f7f9f4;
  --docs-text: #102019;
  --docs-muted: #42594d;
  --docs-border: #cbd6c6;
  --docs-border-strong: #88a190;
  --docs-dot: rgba(34, 84, 61, 0.16);
  --vui-color-canvas: #f4f6f0;
  --vui-color-bg: #f4f6f0;
  --vui-color-surface: #ffffff;
  --vui-color-raised: #ebefe4;
  --vui-color-inset: #f7f9f4;
  --vui-color-text: #102019;
  --vui-color-text-muted: #42594d;
  --vui-color-border: #cbd6c6;
  --vui-color-primary: #1f5a3e;
  --vui-color-on-primary: #ffffff;
  color: #102019;
  color-scheme: light;
}
.docs-ref-live-wrap {
  min-height: 76px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 12px;
}
.docs-variant-strip {
  padding-top: 14px;
  border-top: 1px dashed var(--docs-border);
  display: grid;
  gap: 10px;
}
.docs-variant-label {
  margin: 0;
  font-family: var(--vui-font-mono);
  font-size: 0.74rem;
  color: var(--docs-muted);
}
.docs-variant-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.docs-variant-cell {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  background: var(--docs-surface);
}
.docs-variant-tag {
  font-family: var(--vui-font-mono);
  font-size: 0.7rem;
  color: var(--docs-muted);
}
.docs-knobs-bar {
  padding: 16px;
  border-top: 1px solid var(--docs-border);
  background: var(--docs-surface);
  display: grid;
  gap: 14px;
}
.docs-knobs-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  align-items: start;
}
.docs-knob-item {
  display: grid;
  gap: 6px;
  padding: 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  background: var(--docs-inset);
}
.docs-knob-title {
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--docs-text);
}
.docs-knob-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.82rem;
}
.docs-knob-fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.docs-knob-radio {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--vui-radius-sm);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-surface);
  font-size: 0.78rem;
  cursor: pointer;
}
.docs-knob-radio:has(input:checked) {
  border-color: var(--docs-lime);
  background: var(--docs-lime-tint);
  color: var(--docs-lime);
  font-weight: 600;
}
.docs-state-readout {
  padding: 10px 12px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  background: var(--docs-inset);
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  color: var(--docs-lime);
  overflow-x: auto;
}
.docs-code-card {
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-lg);
  overflow: hidden;
  background: var(--docs-inset);
}
.docs-code-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--docs-border);
  background: var(--docs-raised);
}
.docs-code-card pre {
  margin: 0;
  border: 0;
  border-radius: 0;
}
.tok-kw { color: #c4e456; font-weight: 600; }
.tok-str { color: #86efac; }
.tok-id { color: #93c5fd; }
.tok-cmt { color: #8ba393; font-style: italic; }
.tok-punc { color: #cbd5e1; }
.docs-shell[data-theme="light"] .tok-kw { color: #166534; }
.docs-shell[data-theme="light"] .tok-str { color: #0f766e; }
.docs-shell[data-theme="light"] .tok-id { color: #1d4ed8; }
.docs-shell[data-theme="light"] .tok-cmt { color: #475569; }
.docs-shell[data-theme="light"] .tok-punc { color: #334155; }

.docs-table-scroll,
.benchmark-scroll {
  max-inline-size: 100%;
  overflow-x: auto;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-md);
  background: var(--docs-surface);
}
.docs-props-table td,
.docs-props-table th,
.benchmark-scroll td,
.benchmark-scroll th {
  font-variant-numeric: tabular-nums;
  vertical-align: top;
}

/* Step 4: Cookbook Split-Pane Live Debounced Editor */
.docs-preview {
  overflow: auto;
  padding: 14px;
  background-color: var(--docs-inset);
  background-image: radial-gradient(var(--docs-dot) 1px, transparent 1px);
  background-size: 14px 14px;
  min-height: 220px;
}
.docs-preview [hidden] { display: none; }
.docs-split-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
@media (min-width: 960px) {
  .docs-split-editor {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}
.docs-pane {
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-lg);
  overflow: hidden;
  background: var(--docs-surface);
  display: grid;
  grid-template-rows: auto 1fr;
  min-width: 0;
}
.docs-pane-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--docs-border);
  background: var(--docs-raised);
}
.docs-pane-title {
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--docs-text);
}
.docs-sync-pill {
  font-family: var(--vui-font-mono);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-lime-border);
  background: var(--docs-lime-tint);
  color: var(--docs-lime);
}
.docs-sync-pill[data-state="syncing"] {
  border-color: var(--vui-color-warn-border);
  background: var(--vui-color-warn-surface);
  color: var(--vui-color-warn);
}
.docs-code-editor {
  width: 100%;
  min-height: 320px;
  box-sizing: border-box;
  border: 0;
  padding: 14px;
  margin: 0;
  resize: vertical;
  background: var(--docs-inset);
  color: var(--docs-text);
  font-family: var(--vui-font-mono);
  font-size: 0.82rem;
  line-height: 1.5;
  tab-size: 2;
}
.docs-event-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}
@media (min-width: 820px) {
  .docs-event-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}
.docs-event-box {
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-md);
  background: var(--docs-inset);
  padding: 12px;
  display: grid;
  gap: 8px;
}
.docs-event-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
  max-height: 160px;
  overflow-y: auto;
  font-family: var(--vui-font-mono);
  font-size: 0.75rem;
}
.docs-event-list li {
  padding: 4px 6px;
  border-radius: 4px;
  background: var(--docs-surface);
  border: 1px solid var(--docs-border);
  font-variant-numeric: tabular-nums;
}

/* Step 5: Benchmarks Arena & Strict 1180px Containment */
.docs-bench-container {
  max-width: 1180px;
  margin: 0 auto;
  width: 100%;
  box-sizing: border-box;
}
.bench-hero-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 12px;
}
.bench-hero-tile {
  display: grid;
  gap: 8px;
  padding: 14px;
  border-radius: var(--vui-radius-lg);
  border: 1px solid var(--docs-border);
  background: var(--docs-surface);
}
.bench-hero-tile--vespoli {
  border-color: var(--docs-lime-border);
  background: linear-gradient(180deg, rgba(196, 228, 86, 0.08), var(--docs-surface));
}
.bench-hero-val {
  font-family: var(--vui-font-mono);
  font-size: 1.35rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--docs-lime);
}
.bench-hero-sub {
  font-size: 0.78rem;
  color: var(--docs-muted);
  font-variant-numeric: tabular-nums;
}
.bench-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.bench-tab-btn {
  appearance: none;
  padding: 8px 14px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-surface);
  color: var(--docs-muted);
  font: inherit;
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
}
.bench-tab-btn[aria-selected="true"] {
  background: var(--docs-lime);
  color: var(--docs-lime-ink);
  border-color: var(--docs-lime);
}
.bench-panel[hidden] {
  display: none;
}
.bench-row-vespoli {
  background: rgba(196, 228, 86, 0.08);
  font-weight: 600;
}
.bench-row-vespoli td,
.bench-row-vespoli th {
  border-top: 1px solid rgba(196, 228, 86, 0.35);
  border-bottom: 1px solid rgba(196, 228, 86, 0.35);
}
.bench-row-vespoli th:first-child {
  border-left: 2px solid var(--docs-lime);
}
.bench-num {
  font-family: var(--vui-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.bench-peer-cell {
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
  white-space: normal;
  min-width: 180px;
  max-width: 340px;
}
.bench-arena-row td {
  padding: 10px;
  background: var(--docs-canvas);
}
@media (min-width: 720px) {
  .docs-pillar-grid--four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.bench-metric-cell {
  display: grid;
  gap: 4px;
  min-width: 112px;
}
.bench-bar {
  width: 100%;
  height: 8px;
  appearance: none;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-pill);
  background: var(--docs-inset);
  overflow: hidden;
}
.bench-bar::-webkit-progress-bar {
  background: var(--docs-inset);
  border-radius: var(--vui-radius-pill);
}
.bench-bar::-webkit-progress-value {
  background: #5b7a69;
  border-radius: var(--vui-radius-pill);
}
.bench-bar::-moz-progress-bar {
  background: #5b7a69;
  border-radius: var(--vui-radius-pill);
}
.bench-bar--vespoli::-webkit-progress-value {
  background: var(--docs-lime);
}
.bench-bar--vespoli::-moz-progress-bar {
  background: var(--docs-lime);
}
.bench-speedup {
  display: inline-block;
  font-family: var(--vui-font-mono);
  font-size: 0.72rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding: 2px 7px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-lime-border);
  background: var(--docs-lime-tint);
  color: var(--docs-lime);
  white-space: nowrap;
}
.bench-provenance {
  display: inline-block;
  font-family: var(--vui-font-mono);
  font-size: 0.68rem;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--docs-border-strong);
  color: var(--docs-muted);
}
.bench-test-btn {
  appearance: none;
  padding: 5px 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-lime-border);
  background: var(--docs-lime-tint);
  color: var(--docs-lime);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.bench-test-btn:hover {
  background: var(--docs-lime);
  color: var(--docs-lime-ink);
}
.bench-arena {
  margin-top: 12px;
  padding: 16px;
  border: 1px solid var(--docs-lime-border);
  border-radius: var(--vui-radius-lg);
  background: var(--docs-inset);
  display: grid;
  gap: 12px;
}
.bench-arena[hidden] {
  display: none;
}
.bench-arena-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 10px 14px;
}
.bench-lane-stack {
  display: grid;
  gap: 10px;
}
.bench-lane {
  display: grid;
  gap: 8px;
  padding: 12px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  background: var(--docs-surface);
}
.bench-lane--vespoli {
  border-color: var(--docs-lime-border);
  background: rgba(196, 228, 86, 0.08);
}
.bench-lane-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.bench-lane-time {
  font-family: var(--vui-font-mono);
  font-size: 0.9rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--docs-lime);
}
.bench-lane-frame {
  width: 100%;
  height: 76px;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-sm);
  background: var(--docs-inset);
}
.benchmark-scroll [hidden] { display: none; }
.benchmark-caption {
  text-align: start;
  color: var(--docs-muted);
  padding: var(--vui-space-sm);
}
.benchmark-scroll code { overflow-wrap: anywhere; }
#frameworks #all-implementations { margin-block-start: var(--vui-space-lg); }

/* Race Lane Isolated Document */
.race-lane-body {
  margin: 0;
  padding: 8px 10px;
  background: #0b1410;
  color: #edf3ec;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  overflow-x: clip;
}
.race-lane-title {
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 700;
  color: #c4e456;
}
.race-lane-stage {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 44px;
  overflow: hidden;
}
.race-chip {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid #22372c;
  background: #13201a;
  color: #edf3ec;
  font-size: 11px;
}
.race-chip--lime {
  border-color: rgba(196, 228, 86, 0.45);
  background: rgba(196, 228, 86, 0.14);
  color: #c4e456;
}

/* Narrow / 200% Zoom Reflow Guards (320px and 360px zero overflow) */
@media (max-width: 640px) {
  .docs-header-inner {
    padding: 8px 12px;
  }
  .docs-frame--wide {
    padding: 14px 10px;
  }
  .docs-card-grid,
  .docs-pillar-grid,
  .bench-hero-grid,
  .docs-knobs-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .docs-module-pill {
    padding: 4px 8px;
    font-size: 0.8rem;
  }
  .docs-util-btn,
  .docs-util-link {
    padding: 5px 8px;
    font-size: 0.78rem;
  }
}

@media (forced-colors: active) {
  html, body {
    background: Canvas;
    color: CanvasText;
  }
  .docs-shell,
  .docs-shell[data-theme],
  .docs-ref-stage-surface[data-theme],
  .docs-preview[data-theme] {
    color-scheme: light dark;
    --docs-canvas: Canvas;
    --docs-surface: Canvas;
    --docs-raised: Canvas;
    --docs-inset: Canvas;
    --docs-header-bg: Canvas;
    --docs-lime: LinkText;
    --docs-lime-ink: Canvas;
    --docs-lime-tint: Canvas;
    --docs-lime-border: CanvasText;
    --docs-text: CanvasText;
    --docs-muted: CanvasText;
    --docs-border: CanvasText;
    --docs-border-strong: CanvasText;
    --docs-dot: transparent;
    --vui-color-canvas: Canvas;
    --vui-color-bg: Canvas;
    --vui-color-surface: Canvas;
    --vui-color-raised: Canvas;
    --vui-color-inset: Canvas;
    --vui-color-text: CanvasText;
    --vui-color-text-muted: CanvasText;
    --vui-color-muted: CanvasText;
    --vui-color-inverse: Canvas;
    --vui-color-primary: LinkText;
    --vui-color-primary-hover: LinkText;
    --vui-color-on-primary: Canvas;
    --vui-color-accent: LinkText;
    --vui-color-on-accent: Canvas;
    --vui-color-accent-ink: Canvas;
    --vui-color-border: CanvasText;
    --vui-color-border-strong: CanvasText;
    --vui-color-success: CanvasText;
    --vui-color-warn: CanvasText;
    --vui-color-danger: CanvasText;
    --vui-color-focus: Highlight;
    background: Canvas;
    color: CanvasText;
  }
  .docs-shell .vui-button,
  .docs-shell .vui-button--variant-primary {
    background: ButtonFace;
    color: ButtonText;
    border-color: ButtonText;
  }
  .docs-header,
  .docs-filter-bar,
  .docs-sidebar,
  .docs-comp-card,
  .docs-pillar-card,
  .docs-ref-stage-card,
  .docs-pane,
  .bench-hero-tile,
  .bench-arena,
  .bench-lane,
  .docs-util-btn,
  .docs-drawer-btn,
  .docs-drawer-close,
  .docs-cat-chip,
  .bench-tab-btn,
  .bench-test-btn {
    background: Canvas;
    color: CanvasText;
    border-color: CanvasText;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    transition: none;
    forced-color-adjust: auto;
  }
  .docs-module-pill,
  .docs-sidebar-link,
  .docs-toc-link,
  .docs-util-link,
  .docs-comp-link {
    color: LinkText;
    background: Canvas;
  }
  .docs-module-pill[aria-current],
  .docs-sidebar-link[aria-current="page"] {
    background: Canvas;
    color: LinkText;
    border-color: Highlight;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .docs-cat-chip[aria-pressed="true"],
  .bench-tab-btn[aria-selected="true"] {
    background: Canvas;
    color: CanvasText;
    border-color: Highlight;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .docs-version-pill,
  .docs-size-pill,
  .bench-speedup,
  .docs-sync-pill,
  .docs-eyebrow,
  .docs-sidebar-title,
  .bench-hero-val,
  .bench-lane-time,
  .docs-state-readout,
  .docs-pillar-pkg,
  .docs-kbd,
  .tok-kw,
  .tok-str,
  .tok-id,
  .tok-cmt,
  .tok-punc,
  .race-lane-body,
  .race-lane-title,
  .race-chip,
  .race-chip--lime {
    color: CanvasText;
    border-color: CanvasText;
    background: Canvas;
  }
}
`;
}


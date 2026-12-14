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
        ':root, [data-theme="light"] {',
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
html {
  scroll-padding-top: 84px;
}
html, body {
  margin: 0;
  overflow-x: clip;
  background: #0a0d12;
}
html[data-theme="light"],
html[data-theme="light"] body {
  background: #f4f7fb;
}
.docs-shell {
  display: block;
  min-height: 100vh;
  min-height: 100dvh;
  overflow-x: clip;
  --docs-header-h: 64px;
  --docs-canvas: #0a0d12;
  --docs-surface: #121720;
  --docs-raised: #19202d;
  --docs-inset: #070a0f;
  --docs-accent: #60a5fa;
  --docs-accent-ink: #0a0d12;
  --docs-accent-tint: rgba(96, 165, 250, 0.1);
  --docs-accent-border: rgba(96, 165, 250, 0.55);
  --docs-text: #edf2f7;
  --docs-muted: #9aa8bc;
  --docs-border: #253041;
  --docs-border-strong: #475973;
  --docs-header-bg: rgba(10, 13, 18, 0.86);
  --docs-dot: rgba(96, 165, 250, 0.14);
  --vui-color-canvas: var(--docs-canvas);
  --vui-color-bg: var(--docs-canvas);
  --vui-color-surface: var(--docs-surface);
  --vui-color-raised: var(--docs-raised);
  --vui-color-raised-hover: #212b3d;
  --vui-color-elevated: #171e2a;
  --vui-color-overlay: #141a24;
  --vui-color-backdrop: rgba(6, 9, 14, 0.72);
  --vui-color-active-surface: #1d2a3f;
  --vui-color-inset: var(--docs-inset);
  --vui-color-text: var(--docs-text);
  --vui-color-text-muted: var(--docs-muted);
  --vui-color-muted: var(--docs-muted);
  --vui-color-inverse: #0a0d12;
  --vui-color-border: var(--docs-border);
  --vui-color-border-strong: var(--docs-border-strong);
  --vui-color-accent: var(--docs-accent);
  --vui-color-accent-hover: #93c5fd;
  --vui-color-on-accent: var(--docs-accent-ink);
  --vui-color-accent-ink: var(--docs-accent-ink);
  --vui-color-focus: var(--docs-accent);
  --vui-color-warn: #facc15;
  --vui-color-warn-border: #ca8a04;
  --vui-color-warn-surface: rgba(250, 204, 21, 0.14);
  color-scheme: dark;
  background: var(--docs-canvas);
  color: var(--docs-text);
}
.docs-shell[data-theme="light"] {
  --docs-canvas: #f4f7fb;
  --docs-surface: #ffffff;
  --docs-raised: #edf2f8;
  --docs-inset: #e8eef6;
  --docs-accent: #1d4ed8;
  --docs-accent-ink: #ffffff;
  --docs-accent-tint: rgba(29, 78, 216, 0.09);
  --docs-accent-border: rgba(29, 78, 216, 0.52);
  --docs-text: #0f172a;
  --docs-muted: #475569;
  --docs-border: #cbd5e1;
  --docs-border-strong: #64748b;
  --docs-header-bg: rgba(244, 247, 251, 0.92);
  --docs-dot: rgba(29, 78, 216, 0.14);
  --vui-color-raised-hover: #e1e9f3;
  --vui-color-elevated: #ffffff;
  --vui-color-overlay: #ffffff;
  --vui-color-backdrop: rgba(15, 23, 42, 0.44);
  --vui-color-active-surface: #dbeafe;
  --vui-color-inverse: #f4f7fb;
  --vui-color-primary: #1d4ed8;
  --vui-color-primary-hover: #1e40af;
  --vui-color-on-primary: #ffffff;
  --vui-color-accent: #1d4ed8;
  --vui-color-accent-hover: #1e40af;
  --vui-color-on-accent: #ffffff;
  --vui-color-accent-ink: #ffffff;
  --vui-color-focus: #1d4ed8;
  --vui-color-warn: #7c4a03;
  --vui-color-warn-border: #b45309;
  --vui-color-warn-surface: #fef3c7;
  color-scheme: light;
}
.docs-shell[data-theme="dark"] {
  --vui-color-primary: #60a5fa;
  --vui-color-primary-hover: #93c5fd;
  --vui-color-on-primary: #0a0d12;
}
.docs-shell .vui-link {
  transition: none;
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
  background: var(--docs-accent);
  color: var(--docs-accent-ink);
  font-weight: 700;
  text-decoration: none;
  outline: 2px solid var(--docs-text);
  outline-offset: 2px;
}

/* Explicit high-contrast keyboard focus indicators */
.docs-brand-link:focus-visible,
.docs-module-pill:focus-visible,
.docs-action-btn:focus-visible,
.docs-action-link:focus-visible,
.docs-drawer-btn:focus-visible,
.docs-drawer-close:focus-visible,
.docs-sidebar-link:focus-visible,
.docs-toc-link:focus-visible,
.docs-search-item:focus-visible,
.docs-cat-chip:focus-visible,
.bench-tab-btn:focus-visible,
.bench-test-btn:focus-visible,
.docs-table-scroll:focus-visible,
.benchmark-scroll:focus-visible,
.docs-state-readout:focus-visible,
.bench-arena-title:focus-visible {
  outline: 2px solid var(--docs-accent);
  outline-offset: 2px;
}
.docs-code-editor:focus-visible,
.docs-preview:focus-visible {
  outline: 2px solid var(--docs-accent);
  outline-offset: -2px;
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
  gap: 8px 14px;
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
  background: var(--docs-accent);
  box-shadow: 0 0 0 2px var(--docs-accent-border);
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
  border: 1px solid var(--docs-accent-border);
  background: var(--docs-accent-tint);
  color: var(--docs-accent);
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
  color: var(--docs-accent);
  background: var(--docs-accent-tint);
  border-color: var(--docs-accent-border);
  font-weight: 700;
}
.docs-action-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.docs-action-btn,
.docs-drawer-btn,
.docs-drawer-close {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  min-height: 32px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-surface);
  color: var(--docs-text);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
}
.docs-action-btn:hover,
.docs-drawer-btn:hover,
.docs-drawer-close:hover {
  background: var(--docs-raised);
  border-color: var(--docs-accent-border);
}
.docs-action-btn[aria-pressed="true"] {
  border-color: var(--docs-accent);
  background: var(--docs-accent-tint);
  color: var(--docs-accent);
  font-weight: 700;
}
.docs-action-link {
  display: inline-flex;
  align-items: center;
  padding: 6px 10px;
  min-height: 32px;
  box-sizing: border-box;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border-strong);
  font-size: 0.8125rem;
  font-weight: 600;
  text-decoration: none;
  color: var(--docs-text);
}
.docs-action-link:hover {
  border-color: var(--docs-accent-border);
  color: var(--docs-accent);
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
.docs-drawer-backdrop {
  display: none;
}
.docs-drawer-backdrop[hidden] {
  display: none;
}
.docs-sidebar {
  display: none;
  background: var(--docs-surface);
  border-right: 1px solid var(--docs-border);
  padding: 16px;
  min-width: 0;
}
@media (width < 880px) {
  .docs-header {
    position: static;
  }
  .docs-shell[data-drawer-open="true"] .docs-drawer-backdrop:not([hidden]) {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 75;
    background: rgba(6, 9, 14, 0.68);
  }
  .docs-shell[data-drawer-open="true"] .docs-sidebar {
    display: block;
    position: fixed;
    inset: 0 auto 0 0;
    width: min(290px, 88vw);
    max-height: 100vh;
    max-height: 100dvh;
    overflow-y: auto;
    z-index: 80;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
  }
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
  color: var(--docs-accent);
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
  color: var(--docs-accent);
  background: var(--docs-accent-tint);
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
  color: var(--docs-accent);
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
  top: var(--docs-header-h);
  max-height: calc(100vh - var(--docs-header-h) - 20px);
  max-height: calc(100dvh - var(--docs-header-h) - 20px);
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
  display: flex;
  align-items: center;
  min-height: 28px;
  padding: 3px 6px;
  border-left: 2px solid transparent;
  font-size: 0.8rem;
  text-decoration: none;
  color: var(--docs-muted);
}
.docs-toc-link:hover,
.docs-toc-link[data-active="true"],
.docs-toc-link[aria-current="location"] {
  color: var(--docs-accent);
  border-left-color: var(--docs-accent);
}
@media (min-width: 880px) {
  .docs-drawer-btn,
  .docs-sidebar-head,
  .docs-drawer-backdrop {
    display: none;
  }
  .docs-frame--two,
  .docs-frame--three {
    grid-template-columns: 260px minmax(0, 1fr);
  }
  .docs-sidebar {
    display: block;
    position: sticky;
    top: var(--docs-header-h);
    height: calc(100vh - var(--docs-header-h));
    height: calc(100dvh - var(--docs-header-h));
    overflow-y: auto;
    background: transparent;
  }
  .docs-main {
    padding: 28px 32px 64px;
  }
}
@media (min-width: 880px) and (max-width: 1120px) {
  .docs-shell {
    --docs-header-h: 108px;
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
  max-height: 80vh;
  max-height: 80dvh;
  padding: 0;
  border: 1px solid var(--docs-accent-border);
  border-radius: var(--vui-radius-lg);
  background: var(--docs-surface);
  color: var(--docs-text);
  overflow: hidden;
}
.docs-search-body {
  padding: 18px;
}
.docs-search-dialog::backdrop {
  background: rgba(6, 9, 14, 0.72);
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
  max-height: 46vh;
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
.docs-search-item[data-active="true"],
.docs-search-item[aria-selected="true"] {
  background: var(--docs-accent-tint);
  border-color: var(--docs-accent-border);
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
  border-color: var(--docs-accent-border);
}
.docs-pillar-pkg {
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--docs-accent);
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
  top: var(--docs-header-h);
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
@media (width < 880px) {
  .docs-filter-bar {
    position: static;
  }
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
  min-height: 28px;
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
  border-color: var(--docs-accent-border);
}
.docs-cat-chip[aria-pressed="true"] {
  background: var(--docs-accent);
  color: var(--docs-accent-ink);
  border-color: var(--docs-accent);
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
  min-width: 0;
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
  border-color: var(--docs-accent-border);
}
.docs-comp-card:has(.docs-comp-link:focus-visible) {
  outline: 2px solid var(--docs-accent);
  outline-offset: 2px;
  border-color: var(--docs-accent);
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
  min-width: 0;
}
.docs-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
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
  color: var(--docs-accent);
}
.docs-comp-link:focus-visible {
  outline: none;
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
  color: var(--docs-accent);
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
  min-width: 0;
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
  overflow-x: auto;
  min-width: 0;
  background-color: var(--docs-inset);
  background-image: radial-gradient(var(--docs-dot) 1px, transparent 1px);
  background-size: 16px 16px;
}
.docs-ref-stage-surface[data-theme="dark"],
.docs-preview[data-theme="dark"] {
  --docs-canvas: #0a0d12;
  --docs-surface: #121720;
  --docs-raised: #19202d;
  --docs-inset: #070a0f;
  --docs-accent: #60a5fa;
  --docs-accent-ink: #0a0d12;
  --docs-accent-tint: rgba(96, 165, 250, 0.1);
  --docs-accent-border: rgba(96, 165, 250, 0.55);
  --docs-text: #edf2f7;
  --docs-muted: #9aa8bc;
  --docs-border: #253041;
  --docs-border-strong: #475973;
  --docs-dot: rgba(96, 165, 250, 0.14);
  --vui-color-canvas: #0a0d12;
  --vui-color-bg: #0a0d12;
  --vui-color-surface: #121720;
  --vui-color-raised: #19202d;
  --vui-color-raised-hover: #212b3d;
  --vui-color-elevated: #171e2a;
  --vui-color-overlay: #141a24;
  --vui-color-active-surface: #1d2a3f;
  --vui-color-inset: #070a0f;
  --vui-color-text: #edf2f7;
  --vui-color-text-muted: #9aa8bc;
  --vui-color-muted: #9aa8bc;
  --vui-color-inverse: #0a0d12;
  --vui-color-border: #253041;
  --vui-color-border-strong: #475973;
  --vui-color-primary: #60a5fa;
  --vui-color-primary-hover: #93c5fd;
  --vui-color-on-primary: #0a0d12;
  --vui-color-accent: #60a5fa;
  --vui-color-accent-hover: #93c5fd;
  --vui-color-on-accent: #0a0d12;
  --vui-color-accent-ink: #0a0d12;
  --vui-color-focus: #60a5fa;
  color: #edf2f7;
  color-scheme: dark;
}
.docs-ref-stage-surface[data-theme="light"],
.docs-preview[data-theme="light"] {
  --docs-canvas: #f4f7fb;
  --docs-surface: #ffffff;
  --docs-raised: #edf2f8;
  --docs-inset: #f7fafe;
  --docs-accent: #1d4ed8;
  --docs-accent-ink: #ffffff;
  --docs-accent-tint: rgba(29, 78, 216, 0.09);
  --docs-accent-border: rgba(29, 78, 216, 0.52);
  --docs-text: #0f172a;
  --docs-muted: #475569;
  --docs-border: #cbd5e1;
  --docs-border-strong: #64748b;
  --docs-dot: rgba(29, 78, 216, 0.16);
  --vui-color-canvas: #f4f7fb;
  --vui-color-bg: #f4f7fb;
  --vui-color-surface: #ffffff;
  --vui-color-raised: #edf2f8;
  --vui-color-raised-hover: #e1e9f3;
  --vui-color-elevated: #ffffff;
  --vui-color-overlay: #ffffff;
  --vui-color-active-surface: #dbeafe;
  --vui-color-inset: #f7fafe;
  --vui-color-text: #0f172a;
  --vui-color-text-muted: #475569;
  --vui-color-muted: #475569;
  --vui-color-inverse: #f4f7fb;
  --vui-color-border: #cbd5e1;
  --vui-color-border-strong: #64748b;
  --vui-color-primary: #1d4ed8;
  --vui-color-primary-hover: #1e40af;
  --vui-color-on-primary: #ffffff;
  --vui-color-accent: #1d4ed8;
  --vui-color-accent-hover: #1e40af;
  --vui-color-on-accent: #ffffff;
  --vui-color-accent-ink: #ffffff;
  --vui-color-focus: #1d4ed8;
  color: #0f172a;
  color-scheme: light;
}
.docs-ref-live-wrap {
  min-height: 76px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-width: 0;
}
.docs-variant-strip {
  padding-top: 14px;
  border-top: 1px dashed var(--docs-border);
  display: grid;
  gap: 10px;
  min-width: 0;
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
  max-width: 100%;
  box-sizing: border-box;
}
.docs-variant-specimen {
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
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
  min-width: 0;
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
  min-width: 0;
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
  min-height: 28px;
  font-size: 0.82rem;
  cursor: pointer;
}
.docs-knob-fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  display: block;
  min-width: 0;
}
.docs-knob-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.docs-knob-radio {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 4px 8px;
  box-sizing: border-box;
  border-radius: var(--vui-radius-sm);
  border: 1px solid var(--docs-border-strong);
  background: var(--docs-surface);
  font-size: 0.78rem;
  cursor: pointer;
}
.docs-knob-radio:has(input:checked) {
  border-color: var(--docs-accent);
  background: var(--docs-accent-tint);
  color: var(--docs-accent);
  font-weight: 600;
}
.docs-state-readout {
  padding: 10px 12px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  background: var(--docs-inset);
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  color: var(--docs-accent);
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
.docs-shell,
.docs-ref-stage-surface[data-theme="dark"],
.docs-preview[data-theme="dark"] {
  --tok-kw: #60a5fa;
  --tok-type: #7dd3fc;
  --tok-fn: #fde047;
  --tok-tag: #93c5fd;
  --tok-attr: #c4b5fd;
  --tok-prop: #bae6fd;
  --tok-str: #86efac;
  --tok-num: #fda4af;
  --tok-id: #edf2f7;
  --tok-cmt: #8b9bb4;
  --tok-op: #93c5fd;
  --tok-punc: #a3b2c7;
}
.docs-shell[data-theme="light"],
.docs-ref-stage-surface[data-theme="light"],
.docs-preview[data-theme="light"] {
  --tok-kw: #1d4ed8;
  --tok-type: #0369a1;
  --tok-fn: #7c2d12;
  --tok-tag: #1e40af;
  --tok-attr: #5b21b6;
  --tok-prop: #0f4c81;
  --tok-str: #166534;
  --tok-num: #9f1239;
  --tok-id: #0f172a;
  --tok-cmt: #475569;
  --tok-op: #1d4ed8;
  --tok-punc: #334155;
}
.tok-kw { color: var(--tok-kw); font-weight: 600; }
.tok-type { color: var(--tok-type); }
.tok-fn { color: var(--tok-fn); }
.tok-tag { color: var(--tok-tag); }
.tok-attr { color: var(--tok-attr); }
.tok-prop { color: var(--tok-prop); }
.tok-str { color: var(--tok-str); }
.tok-num { color: var(--tok-num); }
.tok-id { color: var(--tok-id); }
.tok-cmt { color: var(--tok-cmt); font-style: italic; }
.tok-op { color: var(--tok-op); }
.tok-punc { color: var(--tok-punc); }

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
  max-height: 540px;
}
.docs-preview [hidden] { display: none; }
.docs-virtual-viewport {
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid var(--docs-border);
  border-radius: var(--vui-radius-md);
  background: var(--docs-surface);
}
.docs-virtual-viewport thead {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--docs-raised);
}
.docs-split-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
@media (min-width: 1280px) {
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
  border: 1px solid var(--docs-accent-border);
  background: var(--docs-accent-tint);
  color: var(--docs-accent);
}
.docs-sync-pill[data-state="syncing"] {
  border-color: var(--vui-color-warn-border);
  background: var(--vui-color-warn-surface);
  color: var(--vui-color-warn);
}
.docs-code-editor {
  width: 100%;
  height: 420px;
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
  min-width: 0;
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
  overflow-wrap: anywhere;
}

/* Step 5: Benchmarks Arena & Strict 1180px Containment */
.docs-bench-stage {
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
  min-width: 0;
  padding: 14px;
  border-radius: var(--vui-radius-lg);
  border: 1px solid var(--docs-border);
  background: var(--docs-surface);
}
.bench-hero-tile--vespoli {
  border-color: var(--docs-accent-border);
  background: linear-gradient(180deg, var(--docs-accent-tint), var(--docs-surface));
}
.bench-hero-name {
  margin: 0;
  font-size: 0.94rem;
  font-weight: 700;
  line-height: 1.35;
}
.bench-hero-val {
  font-family: var(--vui-font-mono);
  font-size: 1.35rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--docs-accent);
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
  min-height: 36px;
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
  background: var(--docs-accent);
  color: var(--docs-accent-ink);
  border-color: var(--docs-accent);
}
.bench-panel[hidden] {
  display: none;
}
.bench-row-vespoli {
  background: var(--docs-accent-tint);
  font-weight: 600;
}
.bench-row-vespoli td,
.bench-row-vespoli th {
  border-top: 1px solid var(--docs-accent-border);
  border-bottom: 1px solid var(--docs-accent-border);
}
.bench-row-vespoli th:first-child {
  border-left: 2px solid var(--docs-accent);
}
.bench-matrix-table {
  width: 100%;
  min-width: 820px;
  table-layout: fixed;
  border-collapse: collapse;
}
.bench-col-metric { width: 22%; }
.bench-col-vespoli { width: 18%; }
.bench-col-peers { width: auto; }
.bench-col-summary { width: 16%; }
.bench-col-basis { width: 92px; }
.bench-col-action { width: 96px; }
@media (min-width: 1024px) {
  .bench-matrix-table {
    min-width: 0;
  }
}
.bench-matrix-table th,
.bench-matrix-table td {
  padding: 8px 9px;
  vertical-align: top;
}
.bench-matrix-table th[scope="col"] {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bench-matrix-table th[scope="row"],
.benchmark-scroll th[scope="row"] {
  white-space: normal;
  word-break: normal;
  overflow-wrap: break-word;
}
.bench-val-cell {
  font-family: var(--vui-font-mono);
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
  white-space: normal;
  overflow-wrap: break-word;
}
.bench-summary-cell,
.bench-basis-cell,
.bench-action-cell {
  vertical-align: top;
}
.bench-action-cell {
  text-align: right;
  white-space: nowrap;
}
.bench-num {
  font-family: var(--vui-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.bench-text-cell {
  white-space: normal;
  overflow-wrap: break-word;
  min-width: 140px;
}
.bench-peer-cell {
  font-family: var(--vui-font-mono);
  font-size: 0.74rem;
  font-variant-numeric: tabular-nums;
  white-space: normal;
  word-break: normal;
  overflow-wrap: break-word;
}
@media (min-width: 720px) {
  .docs-pillar-grid--four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.bench-metric-cell {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.bench-bar {
  width: 100%;
  height: 7px;
  appearance: none;
  border: 1px solid var(--docs-border-strong);
  border-radius: var(--vui-radius-pill);
  background: var(--docs-inset);
  overflow: hidden;
}
.bench-bar::-webkit-progress-bar {
  background: var(--docs-inset);
  border-radius: var(--vui-radius-pill);
}
.bench-bar::-webkit-progress-value {
  background: #4b6382;
  border-radius: var(--vui-radius-pill);
}
.bench-bar::-moz-progress-bar {
  background: #4b6382;
  border-radius: var(--vui-radius-pill);
}
.bench-bar--vespoli::-webkit-progress-value {
  background: var(--docs-accent);
}
.bench-bar--vespoli::-moz-progress-bar {
  background: var(--docs-accent);
}
.bench-speedup {
  display: inline-block;
  max-width: 100%;
  font-family: var(--vui-font-mono);
  font-size: 0.71rem;
  font-weight: 700;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  padding: 2px 7px;
  border-radius: var(--vui-radius-pill);
  border: 1px solid var(--docs-accent-border);
  background: var(--docs-accent-tint);
  color: var(--docs-accent);
  white-space: normal;
  overflow-wrap: break-word;
}
.bench-provenance {
  display: inline-block;
  font-family: var(--vui-font-mono);
  font-size: 0.67rem;
  line-height: 1.3;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--docs-border-strong);
  color: var(--docs-muted);
  white-space: nowrap;
}
.bench-test-btn {
  appearance: none;
  padding: 5px 8px;
  min-height: 28px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-accent-border);
  background: var(--docs-accent-tint);
  color: var(--docs-accent);
  font: inherit;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.bench-test-btn:hover {
  background: var(--docs-accent);
  color: var(--docs-accent-ink);
}
.bench-arena {
  margin-top: 10px;
  scroll-margin-top: 68px;
  padding: 12px;
  min-width: 0;
  border: 1px solid var(--docs-accent-border);
  border-radius: var(--vui-radius-lg);
  background: var(--docs-inset);
  display: grid;
  gap: 8px;
}
.bench-arena[hidden] {
  display: none;
}
.bench-arena-title {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 700;
}
.bench-arena-note {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.4;
}
.bench-arena-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 8px 12px;
  min-width: 0;
}
.bench-arena-controls > *,
.bench-arena-controls select {
  min-width: 0;
  max-width: 100%;
}
.bench-lane-stack {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
}
@media (min-width: 720px) {
  .bench-lane-stack {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.bench-lane {
  display: grid;
  gap: 5px;
  min-width: 0;
  padding: 8px 10px;
  border-radius: var(--vui-radius-md);
  border: 1px solid var(--docs-border);
  background: var(--docs-surface);
}
.bench-lane--vespoli {
  border-color: var(--docs-accent-border);
  background: var(--docs-accent-tint);
}
.bench-lane-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
}
.bench-lane-name {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 700;
}
.bench-lane-time {
  font-family: var(--vui-font-mono);
  font-size: 0.74rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--docs-accent);
}
.bench-lane-frame {
  width: 100%;
  height: 120px;
  border: 1px solid var(--docs-border-strong);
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

/* Race Lane Same-Origin Document & Rich Visual Workloads */
.race-lane-body {
  margin: 0;
  padding: 6px 8px;
  background: #0a0d12;
  color: #edf2f7;
  font-family: var(--vui-font-sans, system-ui, -apple-system, sans-serif);
  font-size: 11px;
  overflow: hidden;
  box-sizing: border-box;
}
.race-lane-title {
  margin: 0 0 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 700;
  color: #60a5fa;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.race-lane-stage {
  height: 86px;
  overflow: hidden;
}
.race-wrap {
  display: inline-flex;
  align-items: center;
}
.race-btn-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-content: flex-start;
}
.race-ui-btn {
  appearance: none;
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid #304057;
  background: #141b26;
  color: #dce6f2;
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
}
.race-ui-btn--vespoli {
  border-color: rgba(96, 165, 250, 0.5);
  background: rgba(96, 165, 250, 0.14);
  color: #93c5fd;
}
.race-ui-btn--primary {
  border-color: #60a5fa;
  background: #60a5fa;
  color: #0a0d12;
  font-weight: 700;
}
.race-ui-btn--peer-primary {
  border-color: #4b6382;
  background: #1e293b;
  color: #edf2f7;
}
.race-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.race-table th,
.race-table td {
  padding: 2px 6px;
  text-align: left;
  border-bottom: 1px solid #1e293b;
  white-space: nowrap;
}
.race-table th {
  color: #9aa8bc;
  font-weight: 600;
  background: #101620;
}
.race-table--vespoli th {
  color: #60a5fa;
}
.race-td-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 600;
}
.race-td-num {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: #a3b2c7;
}
.race-pill {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9.5px;
  font-weight: 700;
  border: 1px solid #304057;
  background: #151e2b;
  color: #cbd5e1;
}
.race-pill--ok {
  border-color: rgba(96, 165, 250, 0.55);
  background: rgba(96, 165, 250, 0.16);
  color: #93c5fd;
}
.race-pill--peer {
  border-color: #3b4d66;
  background: #172130;
  color: #cbd5e1;
}
.race-pill--warn {
  border-color: #8f6b2e;
  background: rgba(214, 165, 76, 0.16);
  color: #f3c877;
}
.race-select-shell {
  display: grid;
  gap: 4px;
}
.race-field-label {
  font-size: 10px;
  font-weight: 700;
  color: #9aa8bc;
}
.race-native-select {
  width: 100%;
  max-width: 240px;
  padding: 4px 8px;
  border-radius: 5px;
  border: 1px solid rgba(96, 165, 250, 0.55);
  background: #121720;
  color: #edf2f7;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}
.race-combo-head {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  color: #9aa8bc;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid #2b384d;
  background: #121720;
}
.race-listbox {
  list-style: none;
  margin: 0;
  padding: 2px;
  border-radius: 5px;
  border: 1px solid #2b384d;
  background: #0f151f;
  display: grid;
  gap: 2px;
}
.race-listbox-opt {
  padding: 2px 6px;
  border-radius: 3px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  color: #cbd5e1;
}
.race-listbox-opt--active {
  background: #1e2d44;
  color: #ffffff;
  font-weight: 700;
}
.race-visual-stack {
  display: grid;
  gap: 6px;
}
.race-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.race-meta-text {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  color: #9aa8bc;
  font-variant-numeric: tabular-nums;
}
.race-slice-grid {
  display: grid;
  grid-template-columns: repeat(16, minmax(0, 1fr));
  gap: 3px;
}
.race-slice-cell {
  height: 14px;
  border-radius: 2px;
  background: #141c27;
  border: 1px solid #243245;
}
.race-slice-cell--hot {
  background: #60a5fa;
  border-color: #bfdbfe;
}
.race-slice-cell--peer-hot {
  background: #7c95b5;
  border-color: #b6cae3;
}
.race-slice-cell--proxy {
  background: #22324a;
  border-color: #48648c;
}
.race-slice-cell--scan {
  background: #253142;
  border-color: #4a5d78;
}
.race-route-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}
.race-route-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid #243245;
  background: #111824;
  min-width: 0;
}
.race-route-card--hit {
  border-color: rgba(96, 165, 250, 0.4);
}
.race-route-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9.5px;
  color: #dbe6f2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.race-waterfall {
  display: grid;
  gap: 3px;
}
.race-wf-row {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
}
.race-wf-lbl {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9.5px;
  color: #9aa8bc;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.race-wf-bar {
  display: block;
  height: 11px;
  border-radius: 3px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9px;
  line-height: 11px;
  padding: 0 5px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.race-wf-bar--coalesced {
  width: 96%;
  height: 18px;
  line-height: 18px;
  background: #60a5fa;
  color: #0a0d12;
  font-weight: 700;
}
.race-wf-bar--split {
  background: #4a6484;
  width: 34%;
}
.race-wf-bar--hash {
  background: #c28a38;
  width: 38%;
}
.race-wf-step-0 { margin-left: 0; }
.race-wf-step-1 { margin-left: 16%; }
.race-wf-step-2 { margin-left: 34%; }
.race-wf-step-3 { margin-left: 52%; }

.race-lane-body[data-theme="light"] {
  background: #f4f7fb;
  color: #0f172a;
}
.race-lane-body[data-theme="light"] .race-lane-title {
  color: #1d4ed8;
}
.race-lane-body[data-theme="light"] .race-ui-btn {
  border-color: #94a3b8;
  background: #ffffff;
  color: #0f172a;
}
.race-lane-body[data-theme="light"] .race-ui-btn--vespoli {
  border-color: #1d4ed8;
  background: #eff6ff;
  color: #1e3a8a;
}
.race-lane-body[data-theme="light"] .race-ui-btn--primary {
  border-color: #1d4ed8;
  background: #1d4ed8;
  color: #ffffff;
}
.race-lane-body[data-theme="light"] .race-ui-btn--peer-primary {
  border-color: #475569;
  background: #e2e8f0;
  color: #0f172a;
}
.race-lane-body[data-theme="light"] .race-table th {
  background: #eaf0f8;
  color: #1d4ed8;
  border-bottom-color: #cbd5e1;
}
.race-lane-body[data-theme="light"] .race-table td {
  border-bottom-color: #dbe4ef;
}
.race-lane-body[data-theme="light"] .race-td-num,
.race-lane-body[data-theme="light"] .race-field-label,
.race-lane-body[data-theme="light"] .race-meta-text,
.race-lane-body[data-theme="light"] .race-wf-lbl {
  color: #475569;
}
.race-lane-body[data-theme="light"] .race-pill,
.race-lane-body[data-theme="light"] .race-pill--peer {
  border-color: #94a3b8;
  background: #ffffff;
  color: #1e293b;
}
.race-lane-body[data-theme="light"] .race-pill--ok {
  border-color: #1d4ed8;
  background: #eff6ff;
  color: #1e3a8a;
}
.race-lane-body[data-theme="light"] .race-pill--warn {
  border-color: #8a5a14;
  background: #fef3dc;
  color: #6b4309;
}
.race-lane-body[data-theme="light"] .race-native-select,
.race-lane-body[data-theme="light"] .race-combo-head,
.race-lane-body[data-theme="light"] .race-listbox,
.race-lane-body[data-theme="light"] .race-route-card {
  border-color: #94a3b8;
  background: #ffffff;
  color: #0f172a;
}
.race-lane-body[data-theme="light"] .race-listbox-opt,
.race-lane-body[data-theme="light"] .race-route-path {
  color: #0f172a;
}
.race-lane-body[data-theme="light"] .race-listbox-opt--active {
  background: #dbeafe;
  color: #1e3a8a;
}
.race-lane-body[data-theme="light"] .race-slice-cell {
  background: #e2e8f0;
  border-color: #cbd5e1;
}
.race-lane-body[data-theme="light"] .race-slice-cell--hot {
  background: #1d4ed8;
  border-color: #1e3a8a;
}
.race-lane-body[data-theme="light"] .race-slice-cell--peer-hot {
  background: #475569;
  border-color: #334155;
}
.race-lane-body[data-theme="light"] .race-slice-cell--proxy,
.race-lane-body[data-theme="light"] .race-slice-cell--scan {
  background: #cbd5e1;
  border-color: #94a3b8;
}
.race-lane-body[data-theme="light"] .race-wf-bar--coalesced {
  background: #1d4ed8;
  color: #ffffff;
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
  .docs-action-btn,
  .docs-action-link {
    padding: 5px 8px;
    font-size: 0.78rem;
  }
}

@media (forced-colors: active) {
  html, body,
  html[data-theme="light"],
  html[data-theme="light"] body {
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
    --docs-accent: LinkText;
    --docs-accent-ink: Canvas;
    --docs-accent-tint: Canvas;
    --docs-accent-border: CanvasText;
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
    --vui-color-warn-border: CanvasText;
    --vui-color-warn-surface: Canvas;
    --vui-color-danger: CanvasText;
    --vui-color-focus: Highlight;
    background: Canvas;
    color: CanvasText;
  }
  .docs-shell .vui-button,
  .docs-shell .vui-button--variant-primary,
  .docs-action-btn,
  .docs-action-btn:hover,
  .docs-drawer-btn,
  .docs-drawer-btn:hover,
  .docs-drawer-close,
  .docs-drawer-close:hover,
  .docs-cat-chip,
  .docs-cat-chip:hover,
  .bench-tab-btn,
  .bench-test-btn,
  .bench-test-btn:hover {
    background: ButtonFace;
    color: ButtonText;
    border-color: ButtonText;
    transition: none;
    forced-color-adjust: auto;
  }
  .docs-header,
  .docs-filter-bar,
  .docs-sidebar,
  .docs-comp-card,
  .docs-pillar-card,
  .docs-ref-stage-card,
  .docs-pane,
  .bench-hero-tile,
  .bench-hero-tile--vespoli,
  .bench-arena,
  .bench-lane,
  .bench-lane--vespoli {
    background: Canvas;
    color: CanvasText;
    border-color: CanvasText;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    transition: none;
    forced-color-adjust: auto;
  }
  .bench-bar {
    appearance: auto;
    border-color: CanvasText;
  }
  .bench-row-vespoli td,
  .bench-row-vespoli th {
    background: Canvas;
    color: CanvasText;
    border-top-color: CanvasText;
    border-bottom-color: CanvasText;
  }
  .bench-row-vespoli th:first-child {
    border-left: 2px solid Highlight;
  }
  .docs-skip:focus {
    background: Highlight;
    color: HighlightText;
    outline-color: HighlightText;
  }
  .docs-module-pill,
  .docs-module-pill:hover,
  .docs-sidebar-link,
  .docs-sidebar-link:hover,
  .docs-toc-link,
  .docs-toc-link:hover,
  .docs-action-link,
  .docs-action-link:hover,
  .docs-comp-link,
  .docs-comp-link:hover,
  .docs-search-item,
  .docs-search-item:hover {
    color: LinkText;
    background: Canvas;
  }
  .docs-module-pill[aria-current],
  .docs-sidebar-link[aria-current="page"],
  .docs-toc-link[aria-current="location"],
  .docs-toc-link[data-active="true"] {
    background: Canvas;
    color: LinkText;
    border-color: Highlight;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .docs-cat-chip[aria-pressed="true"],
  .bench-tab-btn[aria-selected="true"],
  .docs-action-btn[aria-pressed="true"],
  .docs-search-item[aria-selected="true"],
  .docs-knob-radio:has(input:checked) {
    background: SelectedItem;
    color: SelectedItemText;
    border-color: SelectedItem;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .docs-version-pill,
  .docs-size-pill,
  .bench-speedup,
  .docs-sync-pill,
  .docs-sync-pill[data-state="syncing"],
  .docs-eyebrow,
  .docs-sidebar-title,
  .bench-hero-val,
  .bench-lane-time,
  .docs-state-readout,
  .docs-pillar-pkg,
  .docs-kbd,
  .tok-kw,
  .tok-type,
  .tok-fn,
  .tok-tag,
  .tok-attr,
  .tok-prop,
  .tok-str,
  .tok-num,
  .tok-id,
  .tok-cmt,
  .tok-op,
  .tok-punc,
  .docs-shell[data-theme="light"] .tok-kw,
  .docs-shell[data-theme="light"] .tok-type,
  .docs-shell[data-theme="light"] .tok-fn,
  .docs-shell[data-theme="light"] .tok-tag,
  .docs-shell[data-theme="light"] .tok-attr,
  .docs-shell[data-theme="light"] .tok-prop,
  .docs-shell[data-theme="light"] .tok-str,
  .docs-shell[data-theme="light"] .tok-num,
  .docs-shell[data-theme="light"] .tok-id,
  .docs-shell[data-theme="light"] .tok-cmt,
  .docs-shell[data-theme="light"] .tok-op,
  .docs-shell[data-theme="light"] .tok-punc,
  .race-lane-body,
  .race-lane-body[data-theme="light"],
  .race-lane-title,
  .race-lane-body[data-theme="light"] .race-lane-title,
  .race-ui-btn,
  .race-ui-btn--vespoli,
  .race-ui-btn--primary,
  .race-ui-btn--peer-primary,
  .race-pill,
  .race-pill--ok,
  .race-pill--peer,
  .race-pill--warn,
  .race-native-select,
  .race-combo-head,
  .race-listbox,
  .race-listbox-opt,
  .race-route-card,
  .race-slice-cell,
  .race-table th,
  .race-lane-body[data-theme="light"] .race-ui-btn,
  .race-lane-body[data-theme="light"] .race-ui-btn--vespoli,
  .race-lane-body[data-theme="light"] .race-ui-btn--primary,
  .race-lane-body[data-theme="light"] .race-ui-btn--peer-primary,
  .race-lane-body[data-theme="light"] .race-pill,
  .race-lane-body[data-theme="light"] .race-pill--ok,
  .race-lane-body[data-theme="light"] .race-pill--peer,
  .race-lane-body[data-theme="light"] .race-pill--warn,
  .race-lane-body[data-theme="light"] .race-native-select,
  .race-lane-body[data-theme="light"] .race-combo-head,
  .race-lane-body[data-theme="light"] .race-listbox,
  .race-lane-body[data-theme="light"] .race-listbox-opt,
  .race-lane-body[data-theme="light"] .race-route-card,
  .race-lane-body[data-theme="light"] .race-slice-cell,
  .race-lane-body[data-theme="light"] .race-table th {
    color: CanvasText;
    border-color: CanvasText;
    background: Canvas;
  }
  .race-wf-bar,
  .race-wf-bar--split,
  .race-wf-bar--hash,
  .race-lane-body[data-theme="light"] .race-wf-bar,
  .race-lane-body[data-theme="light"] .race-wf-bar--split,
  .race-lane-body[data-theme="light"] .race-wf-bar--hash {
    border: 1px solid CanvasText;
    background: Canvas;
    color: CanvasText;
  }
  .race-slice-cell--proxy,
  .race-slice-cell--scan,
  .race-lane-body[data-theme="light"] .race-slice-cell--proxy,
  .race-lane-body[data-theme="light"] .race-slice-cell--scan {
    border: 1px dashed CanvasText;
    background: Canvas;
  }
  .race-slice-cell--peer-hot,
  .race-lane-body[data-theme="light"] .race-slice-cell--peer-hot {
    border: 2px solid CanvasText;
    background: Canvas;
  }
  .race-slice-cell--hot,
  .race-wf-bar--coalesced,
  .race-listbox-opt--active,
  .race-lane-body[data-theme="light"] .race-slice-cell--hot,
  .race-lane-body[data-theme="light"] .race-wf-bar--coalesced,
  .race-lane-body[data-theme="light"] .race-listbox-opt--active {
    background: Highlight;
    color: HighlightText;
    border: 1px solid Highlight;
  }
}
`;
}


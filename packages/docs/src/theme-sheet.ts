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
.docs-shell { grid-template-columns: minmax(0, 1fr); }
.docs-header { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem 2rem; padding-block: 1rem; }
.docs-header nav { display: flex; flex-wrap: wrap; gap: .5rem 1rem; }
.docs-header nav [aria-current] { font-weight: 700; text-decoration: underline; text-underline-offset: .25em; }
.docs-skip:not(:focus) { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
.docs-header, .docs-main { color: var(--vui-color-text); }
.docs-main { min-width: 0; overflow-wrap: anywhere; padding-block: 1rem 3rem; }
.docs-main pre { max-width: 100%; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.docs-main code { overflow-wrap: anywhere; }
.docs-preview { overflow: auto; padding: .25rem; }
.docs-preview [hidden] { display: none; }
.docs-catalog { columns: 13rem; }
.docs-catalog li { break-inside: avoid; }
.benchmark-scroll {
  max-inline-size: 100%;
  overflow: auto;
  border: 1px solid var(--vui-color-border);
  border-radius: var(--vui-radius-md);
}
.benchmark-scroll [hidden] { display: none; }
.benchmark-caption {
  text-align: start;
  color: var(--vui-color-text-muted);
  padding: var(--vui-space-sm);
}
.benchmark-scroll td, .benchmark-scroll th {
  vertical-align: top;
}
.benchmark-scroll code { overflow-wrap: anywhere; }
#frameworks #all-implementations { margin-block-start: var(--vui-space-lg); }
`;
}

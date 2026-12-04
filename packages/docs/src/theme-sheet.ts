import { THEME_PRESETS, fontFace, media, type ThemePreset } from "@vespoli/styled";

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
    "/* Generated deterministically from @vespoli/styled THEME_PRESETS -- DO NOT EDIT */"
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

  // The showcase shell declares its own theme tokens, so apply the system palette in both scopes.
  blocks.push(media.forcedColors`
    :root[data-vui-theme],
    .vui-showcase-shell[data-theme] {
      color-scheme: light dark;
      --vui-color-canvas: Canvas;
      --vui-color-text: CanvasText;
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

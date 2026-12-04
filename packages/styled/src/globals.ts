import {
  THEME_PRESETS,
  TOKEN_LIST,
  configure,
  fontFace,
  globalCss,
  keyframes
} from "./index.ts";
import type { FontFaceBlock, GlobalStyleBlock, KeyframesRule } from "./index.ts";

export const defaultThemeConfig = configure({
  color: {
    primary: "#215b42",
    secondary: "#66428a",
    accent: "#c4e86b",
    canvas: "#f4f5ec",
    surface: "#ffffff",
    text: "#172c24",
    textMuted: "#52675b",
    onPrimary: "#ffffff",
    onAccent: "#172c24",
    border: "#d4ded0"
  },
  space: {
    xs: "0.25rem",
    sm: "0.5rem",
    md: "1rem",
    lg: "1.5rem",
    xl: "2rem"
  },
  radius: {
    sm: "4px",
    md: "8px",
    lg: "16px"
  },
  motion: {
    fast: "120ms",
    standard: "240ms",
    emphasized: "420ms"
  },
  themes: THEME_PRESETS
});

export default defaultThemeConfig;

export const glyphFontFace: FontFaceBlock = fontFace({
  family: "vui-glyphs",
  src: 'url("./fonts/vui-glyphs.woff2") format("woff2")',
  display: "block"
});

export const resetFoundation: GlobalStyleBlock = globalCss("reset", [
  { name: "FocusRingWidth", defaultValue: "2px" },
  { name: "FocusRingOffset", defaultValue: "2px" }
])`
  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  ${glyphFontFace.cssText}

  html {
    font-family: var(--vui-font-sans);
    font-size: 16px;
    line-height: var(--vui-line-height-normal);
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
  }

  html,
  body {
    margin: 0;
    background: var(--vui-color-canvas);
    color: var(--vui-color-text);
  }

  button,
  input,
  select,
  textarea {
    font: inherit;
    color: inherit;
  }

  img,
  canvas {
    display: block;
    max-width: 100%;
  }

  :focus-visible {
    outline: $FocusRingWidth solid var(--vui-color-focus);
    outline-offset: $FocusRingOffset;
  }

  [hidden] {
    display: none !important;
  }
`;

export const typographyFoundation: GlobalStyleBlock = globalCss("typography")`
  h1, h2, h3, h4, h5, h6 {
    margin: 0;
    font-weight: var(--vui-font-weight-semibold);
    line-height: var(--vui-line-height-tight);
    letter-spacing: var(--vui-letter-spacing-tight);
    color: var(--vui-color-text);
  }

  p, blockquote, figure, pre, ul, ol, dl, dd {
    margin: 0;
  }

  code, kbd, samp, pre {
    font-family: var(--vui-font-mono);
  }

  a {
    color: var(--vui-color-primary);
    text-underline-offset: 0.18em;
  }
`;

function buildGridRules(): string {
  const breakpoints: ReadonlyArray<{ bp: string; minPx: string; maxW: string }> = [
    { bp: "sm", minPx: "576px", maxW: "$ContainerSm" },
    { bp: "md", minPx: "768px", maxW: "$ContainerMd" },
    { bp: "lg", minPx: "992px", maxW: "$ContainerLg" },
    { bp: "xl", minPx: "1200px", maxW: "$ContainerXl" },
    { bp: "xxl", minPx: "1400px", maxW: "$ContainerXxl" }
  ];

  const xsSpans: string[] = [];
  for (let n = 1; n <= 12; n += 1) {
    xsSpans.push(`.vui-c-xs-${n} { grid-column: span ${n}; }`);
  }
  xsSpans.push(`.vui-c-xs-full { grid-column: 1 / -1; }`);
  for (let o = 0; o <= 11; o += 1) {
    xsSpans.push(`.vui-o-xs-${o} { grid-column-start: ${o + 1}; }`);
  }

  const responsiveBlocks = breakpoints
    .map(({ bp, minPx, maxW }) => {
      const rules: string[] = [
        `  .vui-container { max-width: ${maxW}; }`,
        `  .vui-container--fluid-${bp} { max-width: ${maxW}; }`
      ];
      for (let n = 1; n <= 12; n += 1) {
        rules.push(`  .vui-c-${bp}-${n} { grid-column: span ${n}; }`);
      }
      rules.push(`  .vui-c-${bp}-full { grid-column: 1 / -1; }`);
      for (let o = 0; o <= 11; o += 1) {
        rules.push(`  .vui-o-${bp}-${o} { grid-column-start: ${o + 1}; }`);
      }
      return `@media (min-width: ${minPx}) {\n${rules.join("\n")}\n}`;
    })
    .join("\n\n");

  const gutterMap: ReadonlyArray<{ g: number; token: string }> = [
    { g: 0, token: "$space-0" },
    { g: 1, token: "$space-1" },
    { g: 2, token: "$space-2" },
    { g: 3, token: "$space-3" },
    { g: 4, token: "$space-4" },
    { g: 5, token: "$space-6" },
    { g: 6, token: "$space-8" }
  ];

  const gutterRules = gutterMap
    .map(
      ({ g, token }) =>
        `.vui-g-${g} { column-gap: ${token}; row-gap: ${token}; }\n.vui-gy-${g} { row-gap: ${token}; }`
    )
    .join("\n");

  return `
  .vui-container {
    width: 100%;
    margin-inline: auto;
    padding-inline: $GridGutter;
  }

  .vui-row {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    column-gap: $GridGutter;
    row-gap: $GridGutter;
    min-width: 0;
  }

  .vui-row--align-start { align-items: start; }
  .vui-row--align-center { align-items: center; }
  .vui-row--align-end { align-items: end; }
  .vui-row--align-stretch { align-items: stretch; }

  ${gutterRules}

  .vui-col {
    min-width: 0;
    grid-column: span 12 / span 12;
  }

  ${xsSpans.join("\n")}

  ${responsiveBlocks}

  .vui-container--fluid {
    max-width: 100%;
  }
`;
}

export const gridFoundation: GlobalStyleBlock = globalCss("grid", [
  { name: "GridColumns", defaultValue: "12" },
  { name: "GridGutter", defaultValue: "$space-4" },
  { name: "ContainerSm", defaultValue: "540px" },
  { name: "ContainerMd", defaultValue: "720px" },
  { name: "ContainerLg", defaultValue: "960px" },
  { name: "ContainerXl", defaultValue: "1140px" },
  { name: "ContainerXxl", defaultValue: "1320px" }
])`${buildGridRules()}`;

export const motionKeyframes: readonly KeyframesRule[] = [
  keyframes("vui-motion-expand")`
    from { opacity: 0; transform: scale(var(--vui-motion-scale-subtle)); }
    to { opacity: 1; transform: scale(1); }
  `,
  keyframes("vui-motion-collapse")`
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(var(--vui-motion-scale-subtle)); }
  `,
  keyframes("vui-motion-aperture")`
    from { clip-path: inset(32% round var(--vui-radius-lg)); opacity: 0.35; }
    to { clip-path: inset(0% round 0px); opacity: 1; }
  `,
  keyframes("vui-motion-resolve")`
    from { opacity: 0.45; transform: translateY(var(--vui-motion-distance-sm)); }
    to { opacity: 1; transform: translateY(0); }
  `,
  keyframes("vui-motion-reject")`
    0% { transform: translateX(0); }
    25% { transform: translateX(-5px); }
    50% { transform: translateX(5px); }
    75% { transform: translateX(-3px); }
    100% { transform: translateX(0); }
  `,
  keyframes("vui-motion-advance-left")`
    from { transform: translateX(var(--vui-motion-distance-md)) scale(var(--vui-motion-scale-subtle)); opacity: 0; }
    to { transform: translateX(0) scale(1); opacity: 1; }
  `,
  keyframes("vui-motion-advance-right")`
    from { transform: translateX(-16px) scale(var(--vui-motion-scale-subtle)); opacity: 0; }
    to { transform: translateX(0) scale(1); opacity: 1; }
  `,
  keyframes("vui-motion-flow-up")`
    from { transform: translateY(var(--vui-motion-distance-md)) scale(var(--vui-motion-scale-subtle)); opacity: 0; }
    to { transform: translateY(0) scale(1); opacity: 1; }
  `,
  keyframes("vui-motion-flow-down")`
    from { transform: translateY(-16px) scale(var(--vui-motion-scale-subtle)); opacity: 0; }
    to { transform: translateY(0) scale(1); opacity: 1; }
  `,
  keyframes("vui-motion-loading")`
    from { background-position: 200% 0; }
    to { background-position: -200% 0; }
  `,
  keyframes("vui-motion-depth")`
    from { opacity: 0.65; transform: translateY(var(--vui-motion-distance-sm)); }
    to { opacity: 1; transform: translateY(0); }
  `
];

function buildMotionSlots(): string {
  const slots: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    slots.push(
      `[data-vui-vt="slot-${i}"] { view-transition-name: vui-motion-slot-${i}; }`,
      `::view-transition-group(vui-motion-slot-${i}) { animation-duration: var(--vui-motion-standard); animation-timing-function: var(--vui-ease-out-expo); }`
    );
  }
  return slots.join("\n");
}

export const motionFoundation: GlobalStyleBlock = globalCss("transitions")`
  @view-transition {
    navigation: auto;
  }

  [data-vui-morph="active"] {
    view-transition-name: vui-motion-morph;
    opacity: 1;
    transition: none;
  }

  [data-vui-morph-hidden="true"] {
    visibility: hidden;
  }

  ${buildMotionSlots()}

  ::view-transition-group(vui-motion-morph) {
    animation-duration: var(--vui-motion-standard);
    animation-timing-function: var(--vui-ease-out-expo);
  }

  ::view-transition-old(vui-motion-morph),
  ::view-transition-new(vui-motion-morph) {
    height: 100%;
    width: 100%;
    overflow: clip;
    object-fit: none;
    object-position: top left;
  }

  ::view-transition-old(vui-motion-morph) {
    animation-duration: 60ms;
  }

  ${motionKeyframes.map((k) => k.cssText).join("\n")}

  html:active-view-transition-type(left, right, up, down, iris, aperture, expand, collapse, resolve, reject, continuity)::view-transition-new(root) {
    animation-duration: var(--vui-motion-standard);
    animation-timing-function: var(--vui-ease-out-expo);
  }
  html:active-view-transition-type(left)::view-transition-new(root) { animation-name: vui-motion-advance-left; }
  html:active-view-transition-type(right)::view-transition-new(root) { animation-name: vui-motion-advance-right; }
  html:active-view-transition-type(up)::view-transition-new(root) { animation-name: vui-motion-flow-up; }
  html:active-view-transition-type(down)::view-transition-new(root) { animation-name: vui-motion-flow-down; }
  html:active-view-transition-type(iris)::view-transition-new(root),
  html:active-view-transition-type(aperture)::view-transition-new(root) { animation-name: vui-motion-aperture; }
  html:active-view-transition-type(expand)::view-transition-new(root) { animation-name: vui-motion-expand; }
  html:active-view-transition-type(collapse)::view-transition-new(root) { animation-name: vui-motion-collapse; }
  html:active-view-transition-type(resolve)::view-transition-new(root) { animation-name: vui-motion-resolve; }
  html:active-view-transition-type(reject)::view-transition-new(root) { animation-name: vui-motion-reject; }
  html:active-view-transition-type(continuity)::view-transition-new(root) {
    animation-duration: var(--vui-motion-emphasized);
    animation-name: vui-motion-expand;
  }

  @media (prefers-reduced-motion: no-preference) {
    html:not(:active-view-transition) dialog[open]:not([data-vui-morph="active"]),
    html:not(:active-view-transition) dialog[open]::backdrop {
      opacity: 1;
      transition: opacity var(--vui-motion-fast) var(--vui-ease-out-expo), display var(--vui-motion-fast) allow-discrete, overlay var(--vui-motion-fast) allow-discrete;
      @starting-style {
        opacity: 0;
      }
    }

    [popover]:popover-open {
      opacity: 1;
      transform: translateY(0) scale(1);
      transition: opacity var(--vui-motion-fast) var(--vui-ease-out-expo), transform var(--vui-motion-fast) var(--vui-ease-out-expo), display var(--vui-motion-fast) allow-discrete, overlay var(--vui-motion-fast) allow-discrete;
      @starting-style {
        opacity: 0;
        transform: translateY(var(--vui-motion-distance-sm)) scale(var(--vui-motion-scale-subtle));
      }
    }

    details[open]::details-content {
      opacity: 1;
      transition: opacity var(--vui-motion-fast) var(--vui-ease-out-expo), content-visibility var(--vui-motion-fast) allow-discrete;
      @starting-style {
        opacity: 0;
      }
    }

    [data-loading="true"] {
      background-image: linear-gradient(90deg, transparent, rgba(33, 91, 66, 0.14), transparent);
      background-size: 200% 100%;
      animation: vui-motion-loading 1.2s linear infinite;
    }

    [data-vui-recipe="resolve"] {
      animation: vui-motion-resolve var(--vui-motion-standard) var(--vui-ease-out-expo);
    }

    [data-vui-recipe="reject"],
    [data-vui-recipe="error"] {
      animation: vui-motion-reject var(--vui-motion-standard) var(--vui-ease-tactile);
    }

    [data-vui-recipe="expand"] {
      animation: vui-motion-expand var(--vui-motion-standard) var(--vui-ease-out-expo);
    }

    @supports (animation-timeline: view()) {
      [data-vui-recipe="depth"] {
        animation: vui-motion-depth linear both;
        animation-timeline: view();
        animation-range: entry 0% cover 25%;
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :root {
      --vui-motion-fast: 0ms;
      --vui-motion-standard: 0ms;
      --vui-motion-emphasized: 0ms;
      --vui-motion-intensity: 0;
    }
  }
`;

export const utilitiesFoundation: GlobalStyleBlock = globalCss("utilities")`
  .vui-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .vui-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .vui-tabular-nums {
    font-variant-numeric: tabular-nums;
  }
`;

export const GLOBAL_FOUNDATIONS = {
  tokens: TOKEN_LIST,
  themes: THEME_PRESETS,
  reset: resetFoundation,
  typography: typographyFoundation,
  grid: gridFoundation,
  motion: motionFoundation,
  utilities: utilitiesFoundation
} as const;

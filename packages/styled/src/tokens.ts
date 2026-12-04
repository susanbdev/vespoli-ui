export type TokenDomain =
  | "color"
  | "focus"
  | "state"
  | "border"
  | "radius"
  | "font"
  | "fontSize"
  | "fontWeight"
  | "lineHeight"
  | "letterSpacing"
  | "space"
  | "size"
  | "breakpoint"
  | "grid"
  | "container"
  | "shadow"
  | "zIndex"
  | "motion"
  | "ease";

export interface TokenEntry {
  readonly path: string;
  readonly domain: TokenDomain;
  readonly scssVar: string;
  readonly cssVar: string;
  readonly lightValue: string;
  readonly darkValue: string;
  readonly description: string;
}

export const TOKEN_LIST: readonly TokenEntry[] = [
  // Brand colors (separated from status colors)
  { path: "color.primary", domain: "color", scssVar: "color-primary", cssVar: "--vui-color-primary", lightValue: "#215b42", darkValue: "#6ee7b7", description: "Primary brand interactive color" },
  { path: "color.primaryHover", domain: "color", scssVar: "color-primary-hover", cssVar: "--vui-color-primary-hover", lightValue: "#184733", darkValue: "#a7f3d0", description: "Primary brand hover state" },
  { path: "color.onPrimary", domain: "color", scssVar: "color-on-primary", cssVar: "--vui-color-on-primary", lightValue: "#ffffff", darkValue: "#082218", description: "Foreground ink on primary surfaces" },
  { path: "color.secondary", domain: "color", scssVar: "color-secondary", cssVar: "--vui-color-secondary", lightValue: "#66428a", darkValue: "#c4b5fd", description: "Restrained violet secondary brand color" },
  { path: "color.secondaryHover", domain: "color", scssVar: "color-secondary-hover", cssVar: "--vui-color-secondary-hover", lightValue: "#523370", darkValue: "#ddd6fe", description: "Secondary brand hover state" },
  { path: "color.onSecondary", domain: "color", scssVar: "color-on-secondary", cssVar: "--vui-color-on-secondary", lightValue: "#ffffff", darkValue: "#1e1333", description: "Foreground ink on secondary surfaces" },
  { path: "color.accent", domain: "color", scssVar: "color-accent", cssVar: "--vui-color-accent", lightValue: "#c4e86b", darkValue: "#c4e86b", description: "Verdant botanical accent highlight" },
  { path: "color.accentHover", domain: "color", scssVar: "color-accent-hover", cssVar: "--vui-color-accent-hover", lightValue: "#b3dc4e", darkValue: "#d6f28d", description: "Accent hover highlight" },
  { path: "color.onAccent", domain: "color", scssVar: "color-on-accent", cssVar: "--vui-color-on-accent", lightValue: "#172c24", darkValue: "#12231b", description: "Foreground ink on accent surfaces" },
  { path: "color.accentInk", domain: "color", scssVar: "color-accent-ink", cssVar: "--vui-color-accent-ink", lightValue: "#172c24", darkValue: "#12231b", description: "Alias for foreground ink on accent surfaces" },

  // Canvas, surface, inset, raised, elevated, overlay
  { path: "color.canvas", domain: "color", scssVar: "color-canvas", cssVar: "--vui-color-canvas", lightValue: "#f4f5ec", darkValue: "#0c1511", description: "Page canvas background" },
  { path: "color.bg", domain: "color", scssVar: "color-bg", cssVar: "--vui-color-bg", lightValue: "#f4f5ec", darkValue: "#0c1511", description: "Root document background" },
  { path: "color.surface", domain: "color", scssVar: "color-surface", cssVar: "--vui-color-surface", lightValue: "#ffffff", darkValue: "#121f19", description: "Primary card and container surface" },
  { path: "color.inset", domain: "color", scssVar: "color-inset", cssVar: "--vui-color-inset", lightValue: "#ebeee2", darkValue: "#09100d", description: "Recessed input and well background" },
  { path: "color.raised", domain: "color", scssVar: "color-raised", cssVar: "--vui-color-raised", lightValue: "#f8f9f3", darkValue: "#182921", description: "Subtle raised control surface" },
  { path: "color.raisedHover", domain: "color", scssVar: "color-raised-hover", cssVar: "--vui-color-raised-hover", lightValue: "#e6ece0", darkValue: "#21362c", description: "Hover state for raised controls" },
  { path: "color.elevated", domain: "color", scssVar: "color-elevated", cssVar: "--vui-color-elevated", lightValue: "#ffffff", darkValue: "#1b2e25", description: "Floating popover and menu surface" },
  { path: "color.overlay", domain: "color", scssVar: "color-overlay", cssVar: "--vui-color-overlay", lightValue: "#ffffff", darkValue: "#16261f", description: "Modal dialog and inspector surface" },
  { path: "color.backdrop", domain: "color", scssVar: "color-backdrop", cssVar: "--vui-color-backdrop", lightValue: "rgba(23, 44, 36, 0.44)", darkValue: "rgba(5, 10, 8, 0.68)", description: "Top-layer modal backdrop scrim" },
  { path: "color.activeSurface", domain: "color", scssVar: "color-active-surface", cssVar: "--vui-color-active-surface", lightValue: "#dfeadb", darkValue: "#243b30", description: "Selected row or active item background" },

  // Text, muted text, inverse text
  { path: "color.text", domain: "color", scssVar: "color-text", cssVar: "--vui-color-text", lightValue: "#172c24", darkValue: "#edf3ec", description: "Primary body and heading ink" },
  { path: "color.textMuted", domain: "color", scssVar: "color-text-muted", cssVar: "--vui-color-text-muted", lightValue: "#52675b", darkValue: "#9bb0a3", description: "Secondary metadata and hint ink" },
  { path: "color.muted", domain: "color", scssVar: "color-muted", cssVar: "--vui-color-muted", lightValue: "#52675b", darkValue: "#9bb0a3", description: "Muted foreground text" },
  { path: "color.inverse", domain: "color", scssVar: "color-inverse", cssVar: "--vui-color-inverse", lightValue: "#f4f5ec", darkValue: "#172c24", description: "Inverse text on dark/contrasting surfaces" },

  // Borders & focus indicators
  { path: "color.border", domain: "color", scssVar: "color-border", cssVar: "--vui-color-border", lightValue: "#d4ded0", darkValue: "#263a30", description: "Default structural border color" },
  { path: "color.borderStrong", domain: "color", scssVar: "color-border-strong", cssVar: "--vui-color-border-strong", lightValue: "#7e967c", darkValue: "#436353", description: "High-emphasis control border color" },
  { path: "color.focus", domain: "color", scssVar: "color-focus", cssVar: "--vui-color-focus", lightValue: "#215b42", darkValue: "#c4e86b", description: "Keyboard focus ring color" },
  { path: "focus.width", domain: "focus", scssVar: "focus-width", cssVar: "--vui-focus-width", lightValue: "2px", darkValue: "2px", description: "Focus ring outline thickness" },
  { path: "focus.offset", domain: "focus", scssVar: "focus-offset", cssVar: "--vui-focus-offset", lightValue: "2px", darkValue: "2px", description: "Focus ring outline offset" },
  { path: "state.disabledOpacity", domain: "state", scssVar: "state-disabled-opacity", cssVar: "--vui-state-disabled-opacity", lightValue: "0.48", darkValue: "0.48", description: "Disabled control opacity" },

  // Status colors and corresponding foregrounds, surfaces, borders
  { path: "color.info", domain: "color", scssVar: "color-info", cssVar: "--vui-color-info", lightValue: "#1d4ed8", darkValue: "#60a5fa", description: "Informational status accent" },
  { path: "color.onInfo", domain: "color", scssVar: "color-on-info", cssVar: "--vui-color-on-info", lightValue: "#ffffff", darkValue: "#081a38", description: "Foreground ink on solid info status" },
  { path: "color.infoSurface", domain: "color", scssVar: "color-info-surface", cssVar: "--vui-color-info-surface", lightValue: "#eff6ff", darkValue: "#0c1f3d", description: "Informational notice background" },
  { path: "color.infoBorder", domain: "color", scssVar: "color-info-border", cssVar: "--vui-color-info-border", lightValue: "#93c5fd", darkValue: "#1e40af", description: "Informational notice border" },
  { path: "color.success", domain: "color", scssVar: "color-success", cssVar: "--vui-color-success", lightValue: "#156c43", darkValue: "#34d399", description: "Positive verification status" },
  { path: "color.onSuccess", domain: "color", scssVar: "color-on-success", cssVar: "--vui-color-on-success", lightValue: "#ffffff", darkValue: "#062419", description: "Foreground ink on solid success status" },
  { path: "color.successSurface", domain: "color", scssVar: "color-success-surface", cssVar: "--vui-color-success-surface", lightValue: "#ecfdf5", darkValue: "#08281e", description: "Success notice background" },
  { path: "color.successBorder", domain: "color", scssVar: "color-success-border", cssVar: "--vui-color-success-border", lightValue: "#6ee7b7", darkValue: "#134e3a", description: "Success notice border" },
  { path: "color.warn", domain: "color", scssVar: "color-warn", cssVar: "--vui-color-warn", lightValue: "#9a4a06", darkValue: "#fbbf24", description: "Caution status accent" },
  { path: "color.onWarn", domain: "color", scssVar: "color-on-warn", cssVar: "--vui-color-on-warn", lightValue: "#ffffff", darkValue: "#291703", description: "Foreground ink on solid warning status" },
  { path: "color.warnSurface", domain: "color", scssVar: "color-warn-surface", cssVar: "--vui-color-warn-surface", lightValue: "#fffbeb", darkValue: "#2b1f06", description: "Warning notice background" },
  { path: "color.warnBorder", domain: "color", scssVar: "color-warn-border", cssVar: "--vui-color-warn-border", lightValue: "#fcd34d", darkValue: "#5c420d", description: "Warning notice border" },
  { path: "color.danger", domain: "color", scssVar: "color-danger", cssVar: "--vui-color-danger", lightValue: "#b42318", darkValue: "#f87171", description: "Destructive and error status accent" },
  { path: "color.onDanger", domain: "color", scssVar: "color-on-danger", cssVar: "--vui-color-on-danger", lightValue: "#ffffff", darkValue: "#2c0b0e", description: "Foreground ink on solid danger status" },
  { path: "color.dangerSurface", domain: "color", scssVar: "color-danger-surface", cssVar: "--vui-color-danger-surface", lightValue: "#fef2f2", darkValue: "#2c1014", description: "Danger notice background" },
  { path: "color.dangerBorder", domain: "color", scssVar: "color-danger-border", cssVar: "--vui-color-danger-border", lightValue: "#fca5a5", darkValue: "#5f1e26", description: "Danger notice border" },

  // Border geometry & radii
  { path: "border.width", domain: "border", scssVar: "border-width", cssVar: "--vui-border-width", lightValue: "1px", darkValue: "1px", description: "Hairline border width" },
  { path: "border.widthStrong", domain: "border", scssVar: "border-width-strong", cssVar: "--vui-border-width-strong", lightValue: "2px", darkValue: "2px", description: "Emphasized border width" },
  { path: "border.style", domain: "border", scssVar: "border-style", cssVar: "--vui-border-style", lightValue: "solid", darkValue: "solid", description: "Default border line style" },
  { path: "radius.xs", domain: "radius", scssVar: "radius-xs", cssVar: "--vui-radius-xs", lightValue: "2px", darkValue: "2px", description: "Micro corner radius" },
  { path: "radius.sm", domain: "radius", scssVar: "radius-sm", cssVar: "--vui-radius-sm", lightValue: "4px", darkValue: "4px", description: "Small corner radius" },
  { path: "radius.md", domain: "radius", scssVar: "radius-md", cssVar: "--vui-radius-md", lightValue: "8px", darkValue: "8px", description: "Standard control corner radius" },
  { path: "radius.lg", domain: "radius", scssVar: "radius-lg", cssVar: "--vui-radius-lg", lightValue: "16px", darkValue: "16px", description: "Card and dialog corner radius" },
  { path: "radius.xl", domain: "radius", scssVar: "radius-xl", cssVar: "--vui-radius-xl", lightValue: "24px", darkValue: "24px", description: "Hero surface corner radius" },
  { path: "radius.pill", domain: "radius", scssVar: "radius-pill", cssVar: "--vui-radius-pill", lightValue: "9999px", darkValue: "9999px", description: "Full pill capsule radius" },

  // Typography families, sizes, weights, line-heights, letter-spacing
  { path: "font.sans", domain: "font", scssVar: "font-sans", cssVar: "--vui-font-sans", lightValue: "\"Instrument Sans\", system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif", darkValue: "\"Instrument Sans\", system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif", description: "Primary UI and body sans-serif stack" },
  { path: "font.display", domain: "font", scssVar: "font-display", cssVar: "--vui-font-display", lightValue: "\"Fraunces\", Georgia, Cambria, \"Times New Roman\", serif", darkValue: "\"Fraunces\", Georgia, Cambria, \"Times New Roman\", serif", description: "Editorial display serif stack" },
  { path: "font.mono", domain: "font", scssVar: "font-mono", cssVar: "--vui-font-mono", lightValue: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace", darkValue: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace", description: "System monospace stack for code and digests" },
  { path: "fontSize.xs", domain: "fontSize", scssVar: "font-size-xs", cssVar: "--vui-font-size-xs", lightValue: "0.75rem", darkValue: "0.75rem", description: "12px caption and badge text" },
  { path: "fontSize.sm", domain: "fontSize", scssVar: "font-size-sm", cssVar: "--vui-font-size-sm", lightValue: "0.875rem", darkValue: "0.875rem", description: "14px compact control and table text" },
  { path: "fontSize.md", domain: "fontSize", scssVar: "font-size-md", cssVar: "--vui-font-size-md", lightValue: "1rem", darkValue: "1rem", description: "16px baseline body text" },
  { path: "fontSize.lg", domain: "fontSize", scssVar: "font-size-lg", cssVar: "--vui-font-size-lg", lightValue: "1.125rem", darkValue: "1.125rem", description: "18px lead paragraph and subheading" },
  { path: "fontSize.xl", domain: "fontSize", scssVar: "font-size-xl", cssVar: "--vui-font-size-xl", lightValue: "1.375rem", darkValue: "1.375rem", description: "22px section title" },
  { path: "fontSize.2xl", domain: "fontSize", scssVar: "font-size-2xl", cssVar: "--vui-font-size-2xl", lightValue: "1.75rem", darkValue: "1.75rem", description: "28px page heading" },
  { path: "fontSize.3xl", domain: "fontSize", scssVar: "font-size-3xl", cssVar: "--vui-font-size-3xl", lightValue: "2.25rem", darkValue: "2.25rem", description: "36px editorial display title" },
  { path: "fontWeight.regular", domain: "fontWeight", scssVar: "font-weight-regular", cssVar: "--vui-font-weight-regular", lightValue: "400", darkValue: "400", description: "Regular prose weight" },
  { path: "fontWeight.medium", domain: "fontWeight", scssVar: "font-weight-medium", cssVar: "--vui-font-weight-medium", lightValue: "500", darkValue: "500", description: "Medium label and interactive weight" },
  { path: "fontWeight.semibold", domain: "fontWeight", scssVar: "font-weight-semibold", cssVar: "--vui-font-weight-semibold", lightValue: "600", darkValue: "600", description: "Semibold subheading weight" },
  { path: "fontWeight.bold", domain: "fontWeight", scssVar: "font-weight-bold", cssVar: "--vui-font-weight-bold", lightValue: "700", darkValue: "700", description: "Bold emphasis weight" },
  { path: "lineHeight.tight", domain: "lineHeight", scssVar: "line-height-tight", cssVar: "--vui-line-height-tight", lightValue: "1.2", darkValue: "1.2", description: "Compact heading line height" },
  { path: "lineHeight.normal", domain: "lineHeight", scssVar: "line-height-normal", cssVar: "--vui-line-height-normal", lightValue: "1.5", darkValue: "1.5", description: "Standard UI line height" },
  { path: "lineHeight.relaxed", domain: "lineHeight", scssVar: "line-height-relaxed", cssVar: "--vui-line-height-relaxed", lightValue: "1.65", darkValue: "1.65", description: "Editorial reading line height" },
  { path: "letterSpacing.tight", domain: "letterSpacing", scssVar: "letter-spacing-tight", cssVar: "--vui-letter-spacing-tight", lightValue: "-0.02em", darkValue: "-0.02em", description: "Display heading tracking" },
  { path: "letterSpacing.normal", domain: "letterSpacing", scssVar: "letter-spacing-normal", cssVar: "--vui-letter-spacing-normal", lightValue: "0em", darkValue: "0em", description: "Default body tracking" },
  { path: "letterSpacing.wide", domain: "letterSpacing", scssVar: "letter-spacing-wide", cssVar: "--vui-letter-spacing-wide", lightValue: "0.04em", darkValue: "0.04em", description: "Uppercase overline tracking" },

  // Spacing (numeric scale + semantic aliases) & control heights
  { path: "space.0", domain: "space", scssVar: "space-0", cssVar: "--vui-space-0", lightValue: "0px", darkValue: "0px", description: "Zero spacing" },
  { path: "space.1", domain: "space", scssVar: "space-1", cssVar: "--vui-space-1", lightValue: "4px", darkValue: "4px", description: "4px micro spacing" },
  { path: "space.2", domain: "space", scssVar: "space-2", cssVar: "--vui-space-2", lightValue: "8px", darkValue: "8px", description: "8px compact spacing" },
  { path: "space.3", domain: "space", scssVar: "space-3", cssVar: "--vui-space-3", lightValue: "12px", darkValue: "12px", description: "12px snug spacing" },
  { path: "space.4", domain: "space", scssVar: "space-4", cssVar: "--vui-space-4", lightValue: "16px", darkValue: "16px", description: "16px standard spacing" },
  { path: "space.5", domain: "space", scssVar: "space-5", cssVar: "--vui-space-5", lightValue: "20px", darkValue: "20px", description: "20px comfortable spacing" },
  { path: "space.6", domain: "space", scssVar: "space-6", cssVar: "--vui-space-6", lightValue: "24px", darkValue: "24px", description: "24px section gap" },
  { path: "space.7", domain: "space", scssVar: "space-7", cssVar: "--vui-space-7", lightValue: "32px", darkValue: "32px", description: "32px layout rhythm" },
  { path: "space.8", domain: "space", scssVar: "space-8", cssVar: "--vui-space-8", lightValue: "48px", darkValue: "48px", description: "48px major section rhythm" },
  { path: "space.xs", domain: "space", scssVar: "space-xs", cssVar: "--vui-space-xs", lightValue: "0.25rem", darkValue: "0.25rem", description: "Extra-small semantic space (4px)" },
  { path: "space.sm", domain: "space", scssVar: "space-sm", cssVar: "--vui-space-sm", lightValue: "0.5rem", darkValue: "0.5rem", description: "Small semantic space (8px)" },
  { path: "space.md", domain: "space", scssVar: "space-md", cssVar: "--vui-space-md", lightValue: "1rem", darkValue: "1rem", description: "Medium semantic space (16px)" },
  { path: "space.lg", domain: "space", scssVar: "space-lg", cssVar: "--vui-space-lg", lightValue: "1.5rem", darkValue: "1.5rem", description: "Large semantic space (24px)" },
  { path: "space.xl", domain: "space", scssVar: "space-xl", cssVar: "--vui-space-xl", lightValue: "2rem", darkValue: "2rem", description: "Extra-large semantic space (32px)" },
  { path: "space.2xl", domain: "space", scssVar: "space-2xl", cssVar: "--vui-space-2xl", lightValue: "3rem", darkValue: "3rem", description: "2x-large semantic space (48px)" },
  { path: "size.control.sm", domain: "size", scssVar: "size-control-sm", cssVar: "--vui-size-control-sm", lightValue: "30px", darkValue: "30px", description: "Compact interactive control height" },
  { path: "size.control.md", domain: "size", scssVar: "size-control-md", cssVar: "--vui-size-control-md", lightValue: "36px", darkValue: "36px", description: "Standard interactive control height" },
  { path: "size.control.lg", domain: "size", scssVar: "size-control-lg", cssVar: "--vui-size-control-lg", lightValue: "44px", darkValue: "44px", description: "Touch-friendly prominent control height" },

  // Breakpoints, Grid dimensions & Container max-widths
  { path: "breakpoint.sm", domain: "breakpoint", scssVar: "breakpoint-sm", cssVar: "--vui-breakpoint-sm", lightValue: "576px", darkValue: "576px", description: "Small viewport breakpoint" },
  { path: "breakpoint.md", domain: "breakpoint", scssVar: "breakpoint-md", cssVar: "--vui-breakpoint-md", lightValue: "768px", darkValue: "768px", description: "Medium tablet breakpoint" },
  { path: "breakpoint.lg", domain: "breakpoint", scssVar: "breakpoint-lg", cssVar: "--vui-breakpoint-lg", lightValue: "992px", darkValue: "992px", description: "Large desktop breakpoint" },
  { path: "breakpoint.xl", domain: "breakpoint", scssVar: "breakpoint-xl", cssVar: "--vui-breakpoint-xl", lightValue: "1200px", darkValue: "1200px", description: "Wide desktop breakpoint" },
  { path: "breakpoint.xxl", domain: "breakpoint", scssVar: "breakpoint-xxl", cssVar: "--vui-breakpoint-xxl", lightValue: "1400px", darkValue: "1400px", description: "Ultra-wide viewport breakpoint" },
  { path: "grid.columns", domain: "grid", scssVar: "grid-columns", cssVar: "--vui-grid-columns", lightValue: "12", darkValue: "12", description: "Structural CSS Grid column count" },
  { path: "grid.gutter", domain: "grid", scssVar: "grid-gutter", cssVar: "--vui-grid-gutter", lightValue: "16px", darkValue: "16px", description: "Default structural grid gutter" },
  { path: "container.sm", domain: "container", scssVar: "container-sm", cssVar: "--vui-container-sm", lightValue: "540px", darkValue: "540px", description: "Small container max-width" },
  { path: "container.md", domain: "container", scssVar: "container-md", cssVar: "--vui-container-md", lightValue: "720px", darkValue: "720px", description: "Medium container max-width" },
  { path: "container.lg", domain: "container", scssVar: "container-lg", cssVar: "--vui-container-lg", lightValue: "960px", darkValue: "960px", description: "Large container max-width" },
  { path: "container.xl", domain: "container", scssVar: "container-xl", cssVar: "--vui-container-xl", lightValue: "1140px", darkValue: "1140px", description: "Extra-large container max-width" },
  { path: "container.xxl", domain: "container", scssVar: "container-xxl", cssVar: "--vui-container-xxl", lightValue: "1320px", darkValue: "1320px", description: "2x-extra-large container max-width" },

  // Box shadows / elevation & overlay z-index ordering
  { path: "shadow.xs", domain: "shadow", scssVar: "shadow-xs", cssVar: "--vui-shadow-xs", lightValue: "0 1px 2px rgba(23, 44, 36, 0.06)", darkValue: "0 1px 2px rgba(0, 0, 0, 0.36)", description: "Subtle control elevation" },
  { path: "shadow.sm", domain: "shadow", scssVar: "shadow-sm", cssVar: "--vui-shadow-sm", lightValue: "0 2px 6px rgba(23, 44, 36, 0.08)", darkValue: "0 2px 8px rgba(0, 0, 0, 0.44)", description: "Card and dropdown elevation" },
  { path: "shadow.md", domain: "shadow", scssVar: "shadow-md", cssVar: "--vui-shadow-md", lightValue: "0 8px 24px rgba(23, 44, 36, 0.12)", darkValue: "0 10px 28px rgba(0, 0, 0, 0.56)", description: "Popover and floating panel elevation" },
  { path: "shadow.lg", domain: "shadow", scssVar: "shadow-lg", cssVar: "--vui-shadow-lg", lightValue: "0 20px 48px rgba(23, 44, 36, 0.18)", darkValue: "0 24px 56px rgba(0, 0, 0, 0.68)", description: "Modal dialog and inspector elevation" },
  { path: "zIndex.dropdown", domain: "zIndex", scssVar: "z-index-dropdown", cssVar: "--vui-z-index-dropdown", lightValue: "100", darkValue: "100", description: "Listbox and menu layer" },
  { path: "zIndex.sticky", domain: "zIndex", scssVar: "z-index-sticky", cssVar: "--vui-z-index-sticky", lightValue: "200", darkValue: "200", description: "Sticky header and toolbar layer" },
  { path: "zIndex.popover", domain: "zIndex", scssVar: "z-index-popover", cssVar: "--vui-z-index-popover", lightValue: "300", darkValue: "300", description: "Popover surface layer" },
  { path: "zIndex.modal", domain: "zIndex", scssVar: "z-index-modal", cssVar: "--vui-z-index-modal", lightValue: "400", darkValue: "400", description: "Dialog and inspector fallback layer" },
  { path: "zIndex.toast", domain: "zIndex", scssVar: "z-index-toast", cssVar: "--vui-z-index-toast", lightValue: "500", darkValue: "500", description: "Transient status notice layer" },
  { path: "zIndex.tooltip", domain: "zIndex", scssVar: "z-index-tooltip", cssVar: "--vui-z-index-tooltip", lightValue: "600", darkValue: "600", description: "Tooltip top-most layer" },

  // Motion durations, easing, intensity & spatial displacement
  { path: "motion.fast", domain: "motion", scssVar: "motion-fast", cssVar: "--vui-motion-fast", lightValue: "120ms", darkValue: "120ms", description: "Micro-interaction and press feedback duration" },
  { path: "motion.standard", domain: "motion", scssVar: "motion-standard", cssVar: "--vui-motion-standard", lightValue: "240ms", darkValue: "240ms", description: "Standard spatial morph and disclosure duration" },
  { path: "motion.emphasized", domain: "motion", scssVar: "motion-emphasized", cssVar: "--vui-motion-emphasized", lightValue: "420ms", darkValue: "420ms", description: "Cross-screen and hero aperture duration" },
  { path: "motion.intensity", domain: "motion", scssVar: "motion-intensity", cssVar: "--vui-motion-intensity", lightValue: "1", darkValue: "1", description: "Scalar motion displacement multiplier (0 under reduced motion)" },
  { path: "motion.distanceSm", domain: "motion", scssVar: "motion-distance-sm", cssVar: "--vui-motion-distance-sm", lightValue: "6px", darkValue: "6px", description: "Subtle popover/tooltip offset displacement" },
  { path: "motion.distanceMd", domain: "motion", scssVar: "motion-distance-md", cssVar: "--vui-motion-distance-md", lightValue: "16px", darkValue: "16px", description: "Directional advance/flow displacement" },
  { path: "motion.distanceLg", domain: "motion", scssVar: "motion-distance-lg", cssVar: "--vui-motion-distance-lg", lightValue: "28px", darkValue: "28px", description: "Inspector drawer and page transition displacement" },
  { path: "motion.scaleSubtle", domain: "motion", scssVar: "motion-scale-subtle", cssVar: "--vui-motion-scale-subtle", lightValue: "0.97", darkValue: "0.97", description: "Starting scale for aperture reveals" },
  { path: "ease.standard", domain: "ease", scssVar: "ease-standard", cssVar: "--vui-ease-standard", lightValue: "cubic-bezier(0.2, 0, 0, 1)", darkValue: "cubic-bezier(0.2, 0, 0, 1)", description: "Standard spatial transition curve" },
  { path: "ease.outExpo", domain: "ease", scssVar: "ease-out-expo", cssVar: "--vui-ease-out-expo", lightValue: "cubic-bezier(0.16, 1, 0.3, 1)", darkValue: "cubic-bezier(0.16, 1, 0.3, 1)", description: "Decelerating exponential reveal curve" },
  { path: "ease.tactile", domain: "ease", scssVar: "ease-tactile", cssVar: "--vui-ease-tactile", lightValue: "cubic-bezier(0.32, 1.25, 0.64, 1)", darkValue: "cubic-bezier(0.32, 1.25, 0.64, 1)", description: "Tactile spring-like settle curve" }
] as const;

export const t = {
  color: {
    primary: "var(--vui-color-primary)",
    primaryHover: "var(--vui-color-primary-hover)",
    onPrimary: "var(--vui-color-on-primary)",
    secondary: "var(--vui-color-secondary)",
    secondaryHover: "var(--vui-color-secondary-hover)",
    onSecondary: "var(--vui-color-on-secondary)",
    accent: "var(--vui-color-accent)",
    accentHover: "var(--vui-color-accent-hover)",
    onAccent: "var(--vui-color-on-accent)",
    accentInk: "var(--vui-color-accent-ink)",
    canvas: "var(--vui-color-canvas)",
    bg: "var(--vui-color-bg)",
    surface: "var(--vui-color-surface)",
    inset: "var(--vui-color-inset)",
    raised: "var(--vui-color-raised)",
    raisedHover: "var(--vui-color-raised-hover)",
    elevated: "var(--vui-color-elevated)",
    overlay: "var(--vui-color-overlay)",
    backdrop: "var(--vui-color-backdrop)",
    activeSurface: "var(--vui-color-active-surface)",
    text: "var(--vui-color-text)",
    textMuted: "var(--vui-color-text-muted)",
    muted: "var(--vui-color-muted)",
    inverse: "var(--vui-color-inverse)",
    border: "var(--vui-color-border)",
    borderStrong: "var(--vui-color-border-strong)",
    focus: "var(--vui-color-focus)",
    info: "var(--vui-color-info)",
    onInfo: "var(--vui-color-on-info)",
    infoSurface: "var(--vui-color-info-surface)",
    infoBorder: "var(--vui-color-info-border)",
    success: "var(--vui-color-success)",
    onSuccess: "var(--vui-color-on-success)",
    successSurface: "var(--vui-color-success-surface)",
    successBorder: "var(--vui-color-success-border)",
    warn: "var(--vui-color-warn)",
    onWarn: "var(--vui-color-on-warn)",
    warnSurface: "var(--vui-color-warn-surface)",
    warnBorder: "var(--vui-color-warn-border)",
    danger: "var(--vui-color-danger)",
    onDanger: "var(--vui-color-on-danger)",
    dangerSurface: "var(--vui-color-danger-surface)",
    dangerBorder: "var(--vui-color-danger-border)"
  },
  focus: {
    width: "var(--vui-focus-width)",
    offset: "var(--vui-focus-offset)"
  },
  state: {
    disabledOpacity: "var(--vui-state-disabled-opacity)"
  },
  border: {
    width: "var(--vui-border-width)",
    widthStrong: "var(--vui-border-width-strong)",
    style: "var(--vui-border-style)"
  },
  radius: {
    xs: "var(--vui-radius-xs)",
    sm: "var(--vui-radius-sm)",
    md: "var(--vui-radius-md)",
    lg: "var(--vui-radius-lg)",
    xl: "var(--vui-radius-xl)",
    pill: "var(--vui-radius-pill)"
  },
  font: {
    sans: "var(--vui-font-sans)",
    display: "var(--vui-font-display)",
    mono: "var(--vui-font-mono)"
  },
  fontSize: {
    xs: "var(--vui-font-size-xs)",
    sm: "var(--vui-font-size-sm)",
    md: "var(--vui-font-size-md)",
    lg: "var(--vui-font-size-lg)",
    xl: "var(--vui-font-size-xl)",
    "2xl": "var(--vui-font-size-2xl)",
    "3xl": "var(--vui-font-size-3xl)"
  },
  fontWeight: {
    regular: "var(--vui-font-weight-regular)",
    medium: "var(--vui-font-weight-medium)",
    semibold: "var(--vui-font-weight-semibold)",
    bold: "var(--vui-font-weight-bold)"
  },
  lineHeight: {
    tight: "var(--vui-line-height-tight)",
    normal: "var(--vui-line-height-normal)",
    relaxed: "var(--vui-line-height-relaxed)"
  },
  letterSpacing: {
    tight: "var(--vui-letter-spacing-tight)",
    normal: "var(--vui-letter-spacing-normal)",
    wide: "var(--vui-letter-spacing-wide)"
  },
  space: {
    0: "var(--vui-space-0)",
    1: "var(--vui-space-1)",
    2: "var(--vui-space-2)",
    3: "var(--vui-space-3)",
    4: "var(--vui-space-4)",
    5: "var(--vui-space-5)",
    6: "var(--vui-space-6)",
    7: "var(--vui-space-7)",
    8: "var(--vui-space-8)",
    xs: "var(--vui-space-xs)",
    sm: "var(--vui-space-sm)",
    md: "var(--vui-space-md)",
    lg: "var(--vui-space-lg)",
    xl: "var(--vui-space-xl)",
    "2xl": "var(--vui-space-2xl)"
  },
  size: {
    control: {
      sm: "var(--vui-size-control-sm)",
      md: "var(--vui-size-control-md)",
      lg: "var(--vui-size-control-lg)"
    }
  },
  breakpoint: {
    sm: "var(--vui-breakpoint-sm)",
    md: "var(--vui-breakpoint-md)",
    lg: "var(--vui-breakpoint-lg)",
    xl: "var(--vui-breakpoint-xl)",
    xxl: "var(--vui-breakpoint-xxl)"
  },
  grid: {
    columns: "var(--vui-grid-columns)",
    gutter: "var(--vui-grid-gutter)"
  },
  container: {
    sm: "var(--vui-container-sm)",
    md: "var(--vui-container-md)",
    lg: "var(--vui-container-lg)",
    xl: "var(--vui-container-xl)",
    xxl: "var(--vui-container-xxl)"
  },
  shadow: {
    xs: "var(--vui-shadow-xs)",
    sm: "var(--vui-shadow-sm)",
    md: "var(--vui-shadow-md)",
    lg: "var(--vui-shadow-lg)"
  },
  zIndex: {
    dropdown: "var(--vui-z-index-dropdown)",
    sticky: "var(--vui-z-index-sticky)",
    popover: "var(--vui-z-index-popover)",
    modal: "var(--vui-z-index-modal)",
    toast: "var(--vui-z-index-toast)",
    tooltip: "var(--vui-z-index-tooltip)"
  },
  motion: {
    fast: "var(--vui-motion-fast)",
    standard: "var(--vui-motion-standard)",
    emphasized: "var(--vui-motion-emphasized)",
    intensity: "var(--vui-motion-intensity)",
    distanceSm: "var(--vui-motion-distance-sm)",
    distanceMd: "var(--vui-motion-distance-md)",
    distanceLg: "var(--vui-motion-distance-lg)",
    scaleSubtle: "var(--vui-motion-scale-subtle)"
  },
  ease: {
    standard: "var(--vui-ease-standard)",
    outExpo: "var(--vui-ease-out-expo)",
    tactile: "var(--vui-ease-tactile)"
  },

  // Ergonomic flat camelCase aliases (Section 6 DX compatibility)
  colorPrimary: "var(--vui-color-primary)",
  colorSecondary: "var(--vui-color-secondary)",
  colorAccent: "var(--vui-color-accent)",
  colorCanvas: "var(--vui-color-canvas)",
  colorSurface: "var(--vui-color-surface)",
  colorText: "var(--vui-color-text)",
  colorMuted: "var(--vui-color-muted)",
  colorBorder: "var(--vui-color-border)",
  colorDanger: "var(--vui-color-danger)",
  colorSuccess: "var(--vui-color-success)",
  colorWarn: "var(--vui-color-warn)",
  colorInfo: "var(--vui-color-info)",
  spaceXs: "var(--vui-space-xs)",
  spaceSm: "var(--vui-space-sm)",
  spaceMd: "var(--vui-space-md)",
  spaceLg: "var(--vui-space-lg)",
  spaceXl: "var(--vui-space-xl)",
  radiusSm: "var(--vui-radius-sm)",
  radiusMd: "var(--vui-radius-md)",
  radiusLg: "var(--vui-radius-lg)",
  radiusPill: "var(--vui-radius-pill)",
  motionFast: "var(--vui-motion-fast)",
  motionStandard: "var(--vui-motion-standard)",
  motionEmphasized: "var(--vui-motion-emphasized)"
} as const;

export type Tokens = typeof t;

export interface ThemePreset {
  readonly id: "verdant" | "editorial" | "expressive" | "dense";
  readonly label: string;
  readonly colorScheme: "light" | "dark";
  readonly overrides: Readonly<Record<string, string>>;
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: "verdant",
    label: "Verdant Technical Workspace",
    colorScheme: "light",
    overrides: {}
  },
  {
    id: "editorial",
    label: "Editorial Publication",
    colorScheme: "light",
    overrides: {
      "--vui-color-canvas": "#faf7f2",
      "--vui-color-bg": "#faf7f2",
      "--vui-color-surface": "#fffdf9",
      "--vui-color-inset": "#f1ece3",
      "--vui-color-raised": "#f6f2ea",
      "--vui-color-raised-hover": "#ebe4d8",
      "--vui-color-text": "#1f1a17",
      "--vui-color-text-muted": "#5c534c",
      "--vui-color-muted": "#5c534c",
      "--vui-color-primary": "#7c2d12",
      "--vui-color-primary-hover": "#60210c",
      "--vui-color-on-primary": "#ffffff",
      "--vui-color-accent": "#f3d9b1",
      "--vui-color-on-accent": "#1f1a17",
      "--vui-color-accent-ink": "#1f1a17",
      "--vui-color-border": "#ded6c8",
      "--vui-color-border-strong": "#9c8f7e",
      "--vui-color-focus": "#7c2d12",
      "--vui-radius-sm": "2px",
      "--vui-radius-md": "4px",
      "--vui-radius-lg": "8px",
      "--vui-line-height-normal": "1.6"
    }
  },
  {
    id: "expressive",
    label: "Expressive Consumer Application",
    colorScheme: "light",
    overrides: {
      "--vui-color-canvas": "#f7f4fb",
      "--vui-color-bg": "#f7f4fb",
      "--vui-color-surface": "#ffffff",
      "--vui-color-inset": "#eee8f6",
      "--vui-color-raised": "#f3eefa",
      "--vui-color-raised-hover": "#e5dcf3",
      "--vui-color-text": "#201530",
      "--vui-color-text-muted": "#5b4b73",
      "--vui-color-muted": "#5b4b73",
      "--vui-color-primary": "#66428a",
      "--vui-color-primary-hover": "#523370",
      "--vui-color-on-primary": "#ffffff",
      "--vui-color-secondary": "#215b42",
      "--vui-color-on-secondary": "#ffffff",
      "--vui-color-accent": "#e9d5ff",
      "--vui-color-on-accent": "#201530",
      "--vui-color-accent-ink": "#201530",
      "--vui-color-border": "#dcd2ea",
      "--vui-color-border-strong": "#9b86b8",
      "--vui-color-focus": "#66428a",
      "--vui-radius-sm": "8px",
      "--vui-radius-md": "12px",
      "--vui-radius-lg": "20px"
    }
  },
  {
    id: "dense",
    label: "Information-Dense Engineering Control Surface",
    colorScheme: "dark",
    overrides: {
      "--vui-color-canvas": "#0a0f0d",
      "--vui-color-bg": "#0a0f0d",
      "--vui-color-surface": "#101815",
      "--vui-color-inset": "#070b09",
      "--vui-color-raised": "#15211c",
      "--vui-color-raised-hover": "#1d2e27",
      "--vui-color-elevated": "#182620",
      "--vui-color-overlay": "#14201b",
      "--vui-color-text": "#e8f1ec",
      "--vui-color-text-muted": "#93aa9d",
      "--vui-color-muted": "#93aa9d",
      "--vui-color-primary": "#5eead4",
      "--vui-color-primary-hover": "#99f6e4",
      "--vui-color-on-primary": "#06201d",
      "--vui-color-accent": "#c4e86b",
      "--vui-color-on-accent": "#102018",
      "--vui-color-accent-ink": "#102018",
      "--vui-color-border": "#21332b",
      "--vui-color-border-strong": "#385447",
      "--vui-color-focus": "#5eead4",
      "--vui-size-control-sm": "26px",
      "--vui-size-control-md": "30px",
      "--vui-size-control-lg": "36px",
      "--vui-radius-sm": "2px",
      "--vui-radius-md": "4px",
      "--vui-radius-lg": "6px",
      "--vui-grid-gutter": "12px"
    }
  }
] as const;

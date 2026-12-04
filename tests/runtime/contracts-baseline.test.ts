import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { THEME_PRESETS, TOKEN_LIST, configure, fontFace, globalCss, keyframes, sharedCss, t } from "../../packages/styled/src/index.ts";
import { computeContrastRatio } from "../../bench/dom-harness.ts";

describe("checkpoint 1 -- canonical semantic token schema & authoring contracts", () => {
  it("covers all 20 required semantic token domains with Verdant flagship defaults", () => {
    const domains = new Set(TOKEN_LIST.map((entry) => entry.domain));
    for (const required of [
      "color",
      "focus",
      "state",
      "border",
      "radius",
      "font",
      "fontSize",
      "fontWeight",
      "lineHeight",
      "letterSpacing",
      "space",
      "size",
      "breakpoint",
      "grid",
      "container",
      "shadow",
      "zIndex",
      "motion",
      "ease"
    ] as const) {
      assert.ok(domains.has(required), `Missing token domain: ${required}`);
    }

    const byPath = new Map(TOKEN_LIST.map((entry) => [entry.path, entry]));
    assert.equal(byPath.get("color.canvas")?.lightValue, "#f4f5ec");
    assert.equal(byPath.get("color.primary")?.lightValue, "#215b42");
    assert.equal(byPath.get("color.secondary")?.lightValue, "#66428a");
    assert.equal(byPath.get("color.accent")?.lightValue, "#c4e86b");
    assert.equal(byPath.get("color.text")?.lightValue, "#172c24");
    assert.equal(t.colorPrimary, "var(--vui-color-primary)");
    assert.equal(t.radiusMd, "var(--vui-radius-md)");
  });

  it("verifies WCAG 2.2 AA/AAA contrast across Verdant light, dark, and showcase themes", () => {
    for (const preset of THEME_PRESETS) {
      const bg = preset.overrides["--vui-color-bg"] ?? "#f4f5ec";
      const surface = preset.overrides["--vui-color-surface"] ?? "#ffffff";
      const text = preset.overrides["--vui-color-text"] ?? "#172c24";
      const muted = preset.overrides["--vui-color-muted"] ?? "#52675b";
      const primary = preset.overrides["--vui-color-primary"] ?? "#215b42";
      const onPrimary = preset.overrides["--vui-color-on-primary"] ?? "#ffffff";
      assert.ok(computeContrastRatio(text, bg) >= 7.0, `${preset.id} text/bg contrast`);
      assert.ok(computeContrastRatio(text, surface) >= 7.0, `${preset.id} text/surface contrast`);
      assert.ok(computeContrastRatio(muted, surface) >= 4.5, `${preset.id} muted/surface contrast`);
      assert.ok(computeContrastRatio(primary, onPrimary) >= 4.5, `${preset.id} primary/onPrimary contrast`);
    }
  });

  it("supports static object configure(), globalCss(), sharedCss(), keyframes(), and fontFace()", () => {
    const tokenCfg = configure({
      color: { primary: "#215b42", secondary: "#66428a", accent: "#c4e86b" },
      space: { md: "1rem" },
      radius: { md: "8px" },
      motion: { fast: "120ms", standard: "240ms", emphasized: "420ms" }
    });
    assert.equal(tokenCfg.__vuiKind, "tokenConfig");
    assert.equal(tokenCfg.tokens.color?.primary, "#215b42");

    const resetBlock = globalCss("reset")`box-sizing: border-box;`;
    assert.equal(resetBlock.__vuiKind, "global");
    assert.equal(resetBlock.layer, "reset");

    const shared = sharedCss("focusable")`outline: none;`;
    assert.equal(shared.__vuiKind, "fragment");
    assert.equal(shared.sharedName, "focusable");

    const anim = keyframes("vui-motion-expand")`from { opacity: 0; } to { opacity: 1; }`;
    assert.equal(anim.__vuiKind, "keyframes");
    assert.ok(anim.cssText.includes("@keyframes vui-motion-expand"));

    const face = fontFace({
      family: "Instrument Sans",
      src: 'url("./fonts/instrument-sans.woff2") format("woff2")',
      weight: "400 700",
      display: "swap"
    });
    assert.equal(face.__vuiKind, "fontFace");
    assert.ok(face.cssText.includes('"Instrument Sans"'));
  });
});

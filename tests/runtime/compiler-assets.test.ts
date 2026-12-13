import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { build as viteBuild } from "vite";
import {
  clearCompileCache,
  compileModule,
  compileModuleCached,
  emitComponentScss,
  emitOptionalFontsArtifacts,
  parseUntrustedGoogleFontsCss,
  validateApprovedFontUrl,
  validateWoff2Binary,
  verifyFontLicense
} from "../../packages/styled-compiler/src/index.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");

describe("checkpoint 2 -- static compiler, lexical BEM scope, fonts, and tree shaking", () => {
  it("compiles ActionButton = styled(Button) with local css fragments and ternary selection", () => {
    const src = `
      import { css, styled, t } from "@susanbdev/styled";
      import { Button } from "@susanbdev/ui";

      const primary = css\`
        background: \${t.colorPrimary};
      \`;

      const danger = css\`
        background: \${t.colorDanger};
      \`;

      export const ActionButton = styled(Button)\`
        border-radius: \${t.radiusMd};

        \${({ destructive }) => (destructive ? danger : primary)}
      \`;
    `;

    const compiled = compileModule(src, "ActionButton.tsx");
    assert.equal(compiled.diagnostics.length, 0);
    assert.ok(!compiled.esmCode.includes("@susanbdev/styled"));
    assert.equal(compiled.fragments.length, 2);
    assert.equal(compiled.fragments[0]?.className, "vui-action-button__primary");
    assert.equal(compiled.fragments[1]?.className, "vui-action-button__danger");
    assert.ok(compiled.esmCode.includes("_jsx(Button,"));
    assert.ok(compiled.esmCode.includes("destructive = false"));
    assert.ok(compiled.esmCode.includes("vui-action-button__danger"));
    assert.ok(compiled.esmCode.includes("vui-action-button__primary"));

    const scss = emitComponentScss(compiled.components[0]!, new Set());
    assert.ok(scss.includes(".vui-action-button {"));
    assert.ok(scss.includes(".vui-action-button__primary {"));
    assert.ok(scss.includes(".vui-action-button__danger {"));
  });

  it("prevents lexical collisions across modules declaring identically named fragments", () => {
    const formMod = compileModule(
      `
      import { css, styled, t } from "@susanbdev/styled";
      const danger = css\`color: \${t.color.danger};\`;
      export const Form = styled.form\`
        display: grid;
        \${({ invalid }) => invalid && danger}
      \`;
      `,
      "Form.tsx"
    );
    const cardMod = compileModule(
      `
      import { css, styled, t } from "@susanbdev/styled";
      const danger = css\`border-color: \${t.color.dangerBorder};\`;
      export const Card = styled.section\`
        display: block;
        \${({ invalid }) => invalid && danger}
      \`;
      `,
      "Card.tsx"
    );

    assert.equal(formMod.fragments[0]?.className, "vui-form__danger");
    assert.equal(cardMod.fragments[0]?.className, "vui-card__danger");
    assert.notEqual(formMod.fragments[0]?.className, cardMod.fragments[0]?.className);
  });

  it("supports style maps, compound variants without Cartesian blowup, sharedCss, and container queries", () => {
    const src = `
      import { container, css, sharedCss, styled, t } from "@susanbdev/styled";

      export const focusRing = sharedCss("focus-ring")\`
        outline-offset: 3px;
      \`;

      const toneStyles = {
        neutral: css\`color: \${t.color.text};\`,
        danger: css\`color: \${t.color.danger};\`
      };

      export interface PillStyle {
        tone?: "neutral" | "danger";
        compact?: boolean;
      }

      export const StatusPill = styled.span<PillStyle>\`
        display: inline-flex;
        \${focusRing}
        \${container.up("420px")\`
          padding-inline: 12px;
        \`}
        \${({ tone }) => toneStyles[tone]}
        \${p => p.tone === "danger" && p.compact && css\`
          font-weight: 700;
        \`}
      \`;
    `;

    const compiled = compileModule(src, "StatusPill.tsx");
    assert.equal(compiled.diagnostics.length, 0);
    assert.ok(compiled.esmCode.includes('export const focusRing = "vui-shared--focus-ring";'));

    const scss = emitComponentScss(compiled.components[0]!, new Set());
    assert.ok(scss.includes("@container (min-width: 420px)"));
    assert.ok(scss.includes(".vui-status-pill--tone-neutral"));
    assert.ok(scss.includes(".vui-status-pill--tone-danger"));
    assert.ok(scss.includes(".vui-status-pill.vui-status-pill--tone-danger.vui-status-pill--compact"));
    // Verify no Cartesian neutral+compact class was generated
    assert.ok(!scss.includes("tone-neutral.vui-status-pill--compact"));
  });

  it("rejects unbounded runtime expressions with source line and actionable fix", () => {
    const bad = [
      'import { styled } from "@susanbdev/styled";',
      "export interface BoxProps { width?: number; }",
      "export const DynamicBox = styled.div<BoxProps>`",
      '  width: ${p => p.width + "px"};',
      "`;"
    ].join("\n");
    const res = compileModule(bad, "DynamicBox.tsx");
    assert.equal(res.diagnostics.length, 1);
    assert.equal(res.diagnostics[0]?.code, "VUI001");
    assert.equal(res.diagnostics[0]?.line, 4);
    assert.ok(res.diagnostics[0]?.fix);
  });

  it("caches deterministic compilations and invalidates cleanly", () => {
    clearCompileCache();
    const src = `
      import { styled } from "@susanbdev/styled";
      export const Tag = styled.span\`display: inline-block;\`;
    `;
    const first = compileModuleCached(src, "Tag.tsx", { filePath: "/virtual/Tag.tsx" });
    const second = compileModuleCached(src, "Tag.tsx", { filePath: "/virtual/Tag.tsx" });
    assert.equal(first, second);
    assert.ok(first.cacheKey);
    clearCompileCache("/virtual/Tag.tsx");
    const third = compileModuleCached(src, "Tag.tsx", { filePath: "/virtual/Tag.tsx" });
    assert.notEqual(first, third);
    assert.equal(first.esmCode, third.esmCode);
  });

  it("verifies self-hosted WOFF2 font artifacts, licenses, and untrusted input guards", () => {
    const fontManifest = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "dist", "font-manifest.json"), "utf8")
    ) as { fonts: Array<{ id: string; fileName: string; sha256: string; optional: boolean }> };
    assert.equal(fontManifest.fonts.length, 3);
    for (const f of fontManifest.fonts) {
      const buf = fs.readFileSync(path.join(REPO_ROOT, "dist", "fonts", f.fileName));
      const validated = validateWoff2Binary(buf, f.sha256);
      assert.equal(validated.sha256, f.sha256);
    }

    const stylesCss = fs.readFileSync(path.join(REPO_ROOT, "dist", "styles.css"), "utf8");
    assert.ok(!stylesCss.includes("instrument-sans-latin-"), "Optional prose fonts must not bloat styles.css");

    const instCss = fs.readFileSync(
      path.join(REPO_ROOT, "dist", "css", "fonts-instrument-sans.css"),
      "utf8"
    );
    assert.ok(instCss.includes('"Instrument Sans"'));
    assert.ok(instCss.includes('"Instrument Sans Fallback"'));
    assert.ok(instCss.includes("size-adjust: 100.4%"));

    assert.throws(() => validateApprovedFontUrl("https://evil.example/font.woff2"), /VUI_FONT_015/);
    assert.throws(() => validateApprovedFontUrl("http://fonts.googleapis.com/css2"), /VUI_FONT_014/);
    assert.throws(
      () => parseUntrustedGoogleFontsCss('@import url("https://evil.example/x.css");'),
      /VUI_FONT_018/
    );
    assert.throws(
      () =>
        verifyFontLicense({
          id: "bad",
          family: "Instrument Sans Pro",
          expectedSha256: "00",
          version: "1.0.0",
          weight: "400",
          style: "normal",
          subset: "latin",
          unicodeRange: "U+0000-00FF",
          license: "OFL-1.1",
          copyrightHolder: "Authors",
          reservedFontName: "Instrument Sans",
          preloadRecommended: false
        }),
      /VUI_FONT_012/
    );
  });

  it("can emit glyph metadata without the workspace prose font inputs", () => {
    const out = fs.mkdtempSync(path.join(REPO_ROOT, "dist", "glyph-assets-"));
    try {
      const glyph = fs.readFileSync(path.join(REPO_ROOT, "dist", "fonts", "vui-glyphs.woff2"));
      const { fonts } = emitOptionalFontsArtifacts(out, glyph);
      assert.deepEqual(fonts.map(({ id }) => id), ["vui-glyphs"]);
      assert.deepEqual(fs.readdirSync(path.join(out, "css")), []);
      assert.ok(fs.readFileSync(path.join(out, "fonts", "COPYRIGHT.txt"), "utf8").includes("vui-glyphs.woff2"));
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it("proves JS and CSS tree shaking in real esbuild and Vite production consumer bundles", async () => {
    // 1. Subpath default import + modular Button.css via esbuild
    const subpathBundle = await esbuild.build({
      stdin: {
        contents: `
          import Button from "@susanbdev/ui/Button";
          import "@susanbdev/ui/css/tokens.css";
          import "@susanbdev/ui/css/Button.css";
          export { Button };
        `,
        resolveDir: REPO_ROOT,
        sourcefile: "consumer-subpath.tsx",
        loader: "tsx"
      },
      bundle: true,
      minify: true,
      write: false,
      outdir: path.join(REPO_ROOT, "dist", "__virtual_esbuild"),
      format: "esm",
      external: ["react", "react/jsx-runtime"]
    });

    const jsOut = subpathBundle.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
    const cssOut = subpathBundle.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";

    assert.ok(jsOut.includes("vui-button"), "Expected Button implementation in JS bundle");
    assert.ok(!jsOut.includes("vui-table"), "Unrelated Table JS leaked into Button subpath bundle");
    assert.ok(!jsOut.includes("vui-dialog"), "Unrelated Dialog JS leaked into Button subpath bundle");
    assert.ok(!jsOut.includes("vui-select"), "Sibling Select JS leaked into Button subpath bundle");
    assert.ok(!jsOut.includes("@tanstack/react-query"), "Query library leaked into core UI bundle");
    assert.ok(cssOut.includes(".vui-button"), "Expected .vui-button in CSS bundle");
    assert.ok(cssOut.includes("--vui-color-primary"), "Expected tokens in CSS bundle");
    assert.ok(!cssOut.includes(".vui-table"), "Unrelated .vui-table CSS leaked into modular CSS bundle");
    assert.ok(!cssOut.includes(".vui-dialog"), "Unrelated .vui-dialog CSS leaked into modular CSS bundle");

    // 2. Barrel named import { Button } from "@susanbdev/ui" via esbuild
    const barrelBundle = await esbuild.build({
      stdin: {
        contents: `
          import { Button } from "@susanbdev/ui";
          export { Button };
        `,
        resolveDir: REPO_ROOT,
        sourcefile: "consumer-barrel.tsx",
        loader: "tsx"
      },
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      external: ["react", "react/jsx-runtime"]
    });

    const barrelJs = barrelBundle.outputFiles[0]?.text ?? "";
    assert.ok(barrelJs.includes("vui-button"));
    assert.ok(!barrelJs.includes("vui-table"), "Unrelated Table JS leaked into barrel Button bundle");
    assert.ok(!barrelJs.includes("vui-canvas-stage"), "Unrelated CanvasStage JS leaked into barrel Button bundle");
    assert.ok(Buffer.byteLength(barrelJs, "utf8") < 1200, `Barrel Button JS unexpectedly large: ${barrelJs.length} B`);

    // 3. Vite 8 (Rolldown) production bundle verification over real package exports
    const viteEntry = path.join(REPO_ROOT, "dist", "__vite_consumer_entry.js");
    fs.writeFileSync(
      viteEntry,
      `import Button from "@susanbdev/ui/Button";\nimport { Card } from "@susanbdev/ui";\nexport { Button, Card };\n`,
      "utf8"
    );
    try {
      const viteResult = await viteBuild({
        root: REPO_ROOT,
        logLevel: "silent",
        build: {
          write: false,
          minify: true,
          lib: {
            entry: viteEntry,
            formats: ["es"],
            fileName: "bundle"
          },
          rollupOptions: {
            external: ["react", "react/jsx-runtime"]
          }
        }
      });

      const viteOutArr = Array.isArray(viteResult) ? viteResult : [viteResult];
      const firstChunk =
        "output" in viteOutArr[0]!
          ? viteOutArr[0].output.find((o) => o.type === "chunk")
          : undefined;
      assert.ok(firstChunk && firstChunk.code.includes("vui-button"));
      assert.ok(firstChunk && firstChunk.code.includes("vui-card"));
      assert.ok(firstChunk && !firstChunk.code.includes("vui-table"));
      assert.ok(firstChunk && !firstChunk.code.includes("vui-dialog"));
    } finally {
      fs.rmSync(viteEntry, { force: true });
    }
  });
});

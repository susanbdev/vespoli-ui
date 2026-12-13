import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { build as viteBuild } from "vite";
import {
  compileScssInline,
  createEsbuildPlugin,
  createVitePlugin,
  renderSsrStylesheetLinks,
  resolveComponentStylesheets
} from "../../packages/styled-compiler/src/index.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");

function extractViteOutputs(viteResult: Awaited<ReturnType<typeof viteBuild>>): {
  jsCode: string;
  cssCode: string;
} {
  const arr = Array.isArray(viteResult) ? viteResult : [viteResult];
  let jsCode = "";
  let cssCode = "";
  for (const buildOut of arr) {
    if (!("output" in buildOut)) continue;
    for (const item of buildOut.output) {
      if (item.type === "chunk") {
        jsCode += item.code + "\n";
      } else if (item.fileName.endsWith(".css")) {
        cssCode += String(item.source) + "\n";
      }
    }
  }
  return { jsCode, cssCode };
}

describe("F-02 -- Automatic static stylesheet retention across Vite 8, esbuild, and SSR", () => {
  it("automatically retains Button.css from ordinary `import { Button } from '@susanbdev/ui'` and excludes unrelated component styles in Vite 8 and esbuild", async () => {
    const workDir = path.join(REPO_ROOT, ".f02-auto-button");
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.mkdirSync(workDir, { recursive: true });

    const entryFile = path.join(workDir, "App.tsx");
    // Notice: ZERO manual CSS imports; also includes unused `Dialog`, type-only `TableStyleProps`, and non-component `transitionTo`!
    fs.writeFileSync(
      entryFile,
      [
        'import React from "react";',
        'import { Button, Dialog, type TableStyleProps, transitionTo } from "@susanbdev/ui";',
        "",
        "export type UnusedTableType = TableStyleProps;",
        "",
        "export function SaveControl() {",
        "  return (",
        '    <Button variant="primary" onClick={() => void transitionTo}>',
        "      Save changes",
        "    </Button>",
        "  );",
        "}",
        ""
      ].join("\n"),
      "utf8"
    );

    try {
      // 1. Production Vite 8 build
      const vitePlugin = createVitePlugin();
      const viteRes = await viteBuild({
        root: REPO_ROOT,
        logLevel: "silent",
        plugins: [vitePlugin],
        build: {
          write: false,
          minify: true,
          lib: {
            entry: entryFile,
            formats: ["es"],
            fileName: "app"
          },
          rollupOptions: {
            external: ["react", "react/jsx-runtime"]
          }
        }
      });
      const viteOut = extractViteOutputs(viteRes);

      assert.ok(viteOut.cssCode.includes(".vui-button"), "Vite CSS must retain .vui-button");
      assert.ok(!viteOut.cssCode.includes(".vui-dialog"), "Unused Dialog import must NOT retain .vui-dialog CSS");
      assert.ok(!viteOut.cssCode.includes(".vui-table"), "Type-only TableStyleProps must NOT retain .vui-table CSS");
      assert.ok(!viteOut.cssCode.includes(".vui-canvas-stage"), "Unrelated CanvasStage CSS must be excluded");
      assert.ok(!viteOut.cssCode.includes(".vui-select"), "Sibling Select CSS from controls module must be excluded");
      assert.ok(!viteOut.cssCode.includes("--vui-color-primary:"), "Default foundations=[] must not force global :root tokens");

      assert.ok(!viteOut.jsCode.includes("insertRule"), "Zero runtime CSS injection in Vite JS");
      assert.ok(!viteOut.jsCode.includes("CSSStyleSheet"), "Zero CSSStyleSheet runtime in Vite JS");
      assert.ok(!viteOut.jsCode.includes("@susanbdev/styled"), "Zero @susanbdev/styled runtime in Vite JS");
      assert.deepEqual(vitePlugin.getRetainedCssAssets(), ["@susanbdev/ui/css/Button.css"]);

      // 2. Production esbuild build
      const esbPlugin = createEsbuildPlugin({ minify: true });
      const esbRes = await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        minify: true,
        write: false,
        outdir: path.join(workDir, "esb-dist"),
        format: "esm",
        jsx: "automatic",
        external: ["react", "react/jsx-runtime"],
        plugins: [esbPlugin]
      });

      const esbJs = esbRes.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
      const esbCss = esbRes.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";

      assert.ok(esbCss.includes("@layer vui.reset,vui.tokens"), "esbuild CSS must preserve canonical @layer order header");
      assert.ok(esbCss.includes(".vui-button"), "esbuild CSS must retain .vui-button");
      assert.ok(!esbCss.includes(".vui-dialog"), "esbuild CSS must exclude unused .vui-dialog");
      assert.ok(!esbCss.includes(".vui-table"), "esbuild CSS must exclude .vui-table");
      assert.ok(!esbCss.includes(".vui-canvas-stage"), "esbuild CSS must exclude .vui-canvas-stage");
      assert.ok(!esbJs.includes("insertRule"), "Zero runtime style injection in esbuild JS");
      assert.deepEqual(esbPlugin.getRetainedCssAssets(), ["@susanbdev/ui/css/Button.css"]);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });

  it("retains transitive component stylesheet dependencies in deterministic base-before-derived order", async () => {
    const workDir = path.join(REPO_ROOT, ".f02-transitive");
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.mkdirSync(workDir, { recursive: true });

    // AlertBanner -> Notice.css + AlertBanner.css
    // Pagination -> Button.css + Pagination.css
    // FacetList -> FacetItem.css + FacetList.css
    // HeroAction = styled(IconButton) -> Button.css + IconButton.css + HeroAction CSS
    const entryFile = path.join(workDir, "CompositeView.tsx");
    fs.writeFileSync(
      entryFile,
      [
        'import React from "react";',
        'import { styled, t } from "@susanbdev/styled";',
        'import { AlertBanner, FacetList } from "@susanbdev/ui";',
        'import IconButton from "@susanbdev/ui/IconButton";',
        'import Pagination from "@susanbdev/ui/Pagination";',
        "",
        "export const HeroAction = styled(IconButton)`",
        "  padding-inline: ${t.space[5]};",
        "`;",
        "",
        "export function CompositeView() {",
        "  return (",
        "    <div>",
        '      <AlertBanner tone="warning">Check deployment</AlertBanner>',
        '      <FacetList items={[{ key: "prod", label: "Production", count: 3 }]} />',
        '      <Pagination summary="Page 1 of 4" hasNext />',
        '      <HeroAction aria-label="Launch">Go</HeroAction>',
        "    </div>",
        "  );",
        "}",
        ""
      ].join("\n"),
      "utf8"
    );

    try {
      for (const bundler of ["vite", "esbuild"] as const) {
        let cssCode = "";
        if (bundler === "vite") {
          const plugin = createVitePlugin({ minify: true });
          const res = await viteBuild({
            root: REPO_ROOT,
            logLevel: "silent",
            plugins: [plugin],
            build: {
              write: false,
              minify: true,
              lib: { entry: entryFile, formats: ["es"], fileName: "comp" },
              rollupOptions: { external: ["react", "react/jsx-runtime"] }
            }
          });
          cssCode = extractViteOutputs(res).cssCode;
        } else {
          const plugin = createEsbuildPlugin({ minify: true });
          const res = await esbuild.build({
            entryPoints: [entryFile],
            bundle: true,
            minify: true,
            write: false,
            outdir: path.join(workDir, "esb-out"),
            format: "esm",
            jsx: "automatic",
            external: ["react", "react/jsx-runtime"],
            plugins: [plugin]
          });
          cssCode = res.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
        }

        const idxNotice = cssCode.indexOf(".vui-notice");
        const idxAlertBanner = cssCode.indexOf(".vui-alert-banner");
        const idxFacetItem = cssCode.indexOf(".vui-facet-item");
        const idxFacetList = cssCode.indexOf(".vui-facet-list");
        const idxButton = cssCode.indexOf(".vui-button");
        const idxIconButton = cssCode.indexOf(".vui-icon-button");
        const idxPagination = cssCode.indexOf(".vui-pagination");
        const idxHeroAction = cssCode.indexOf(".vui-hero-action");

        assert.ok(idxNotice >= 0, `[${bundler}] Missing transitive base .vui-notice`);
        assert.ok(idxAlertBanner > idxNotice, `[${bundler}] .vui-notice must precede derived .vui-alert-banner`);
        assert.ok(idxFacetItem >= 0, `[${bundler}] Missing transitive composed .vui-facet-item`);
        assert.ok(idxFacetList > idxFacetItem, `[${bundler}] .vui-facet-item must precede .vui-facet-list`);
        assert.ok(idxButton >= 0, `[${bundler}] Missing transitive base .vui-button`);
        assert.ok(idxIconButton > idxButton, `[${bundler}] .vui-button must precede derived .vui-icon-button`);
        assert.ok(idxPagination > idxButton, `[${bundler}] .vui-button must precede .vui-pagination`);
        assert.ok(idxHeroAction > idxIconButton, `[${bundler}] .vui-icon-button must precede consumer .vui-hero-action`);

        // Unrelated components remain 100% excluded
        assert.ok(!cssCode.includes(".vui-dialog"), `[${bundler}] Unrelated .vui-dialog leaked`);
        assert.ok(!cssCode.includes(".vui-table"), `[${bundler}] Unrelated .vui-table leaked`);
        assert.ok(!cssCode.includes(".vui-canvas-stage"), `[${bundler}] Unrelated .vui-canvas-stage leaked`);
      }
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });

  it("enforces explicit global foundation selection in canonical @layer priority order and supports server-safe SSR asset discovery", async () => {
    const workDir = path.join(REPO_ROOT, ".f02-foundations-ssr");
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.mkdirSync(workDir, { recursive: true });

    const entryFile = path.join(workDir, "SsrPage.tsx");
    fs.writeFileSync(
      entryFile,
      [
        'import React from "react";',
        'import { AlertBanner, Button } from "@susanbdev/ui";',
        "",
        "export function SsrPage() {",
        '  return <div><AlertBanner tone="info">Ready</AlertBanner><Button>Continue</Button></div>;',
        "}",
        ""
      ].join("\n"),
      "utf8"
    );

    try {
      // 1. Deliberately pass foundations out of order: utilities, tokens, reset -> must emit reset -> tokens -> utilities -> Notice -> AlertBanner -> Button
      const clientPlugin = createEsbuildPlugin({
        foundations: ["utilities", "tokens", "reset"],
        minify: true
      });
      const clientBuild = await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        minify: true,
        write: false,
        outdir: path.join(workDir, "client"),
        format: "esm",
        jsx: "automatic",
        external: ["react", "react/jsx-runtime"],
        plugins: [clientPlugin]
      });
      const clientCss = clientBuild.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";

      const idxReset = clientCss.indexOf("box-sizing:border-box");
      const idxTokens = clientCss.indexOf("--vui-color-primary:");
      const idxUtilities = clientCss.indexOf(".vui-sr-only");
      const idxNotice = clientCss.indexOf(".vui-notice");
      const idxAlert = clientCss.indexOf(".vui-alert-banner");
      const idxBtn = clientCss.indexOf(".vui-button");

      assert.ok(idxReset >= 0 && idxTokens > idxReset, "reset must precede tokens");
      assert.ok(idxUtilities > idxTokens, "tokens must precede utilities");
      assert.ok(idxNotice > idxUtilities, "foundations must precede component CSS");
      assert.ok(idxAlert > idxNotice && idxBtn > idxAlert, "component CSS follows deterministic order");

      // 2. SSR build: server-safe JS (zero .css side-effect imports in SSR output) + exact SSR asset discovery
      const ssrEsbPlugin = createEsbuildPlugin({
        ssr: true,
        foundations: ["reset", "tokens"]
      });
      const ssrBuild = await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        write: false,
        format: "esm",
        platform: "neutral",
        jsx: "automatic",
        external: ["react", "react/jsx-runtime"],
        plugins: [ssrEsbPlugin]
      });
      assert.equal(
        ssrBuild.outputFiles.some((f) => f.path.endsWith(".css")),
        false,
        "SSR mode must not emit or require Node .css loaders"
      );
      const discovered = ssrEsbPlugin.getRetainedCssAssets();
      assert.deepEqual(discovered, [
        "@susanbdev/ui/css/reset.css",
        "@susanbdev/ui/css/tokens.css",
        "@susanbdev/ui/css/Notice.css",
        "@susanbdev/ui/css/AlertBanner.css",
        "@susanbdev/ui/css/Button.css"
      ]);

      // 3. Vite transform(..., { ssr: true }) parity
      const viteSsrPlugin = createVitePlugin({ foundations: ["reset", "tokens"] });
      const ssrTransformed = viteSsrPlugin.transform(
        fs.readFileSync(entryFile, "utf8"),
        entryFile,
        { ssr: true }
      );
      assert.equal(ssrTransformed, null, "Non-@susanbdev/styled SSR module needs zero CSS side-effect injection");
      assert.deepEqual(viteSsrPlugin.getRetainedCssAssets(), discovered);

      // 4. Standalone manifest-driven SSR link discovery
      assert.deepEqual(
        resolveComponentStylesheets(["AlertBanner", "Button"], {
          foundations: ["reset", "tokens"]
        }),
        discovered
      );
      const linkHtml = renderSsrStylesheetLinks(discovered, { hrefPrefix: "/static/css" });
      assert.equal(
        linkHtml,
        [
          '<link rel="stylesheet" href="/static/css/reset.css" />',
          '<link rel="stylesheet" href="/static/css/tokens.css" />',
          '<link rel="stylesheet" href="/static/css/Notice.css" />',
          '<link rel="stylesheet" href="/static/css/AlertBanner.css" />',
          '<link rel="stylesheet" href="/static/css/Button.css" />'
        ].join("\n")
      );

      // 5. Explicit manual CSS & SCSS consumption without compiler plugin remains intact
      const scssCustom = compileScssInline(
        '@use "@susanbdev/ui/scss" with ($ButtonPaddingX: 22px);',
        path.join(REPO_ROOT, "dist", "scss"),
        true
      );
      assert.ok(scssCustom.includes("22px"));
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
});

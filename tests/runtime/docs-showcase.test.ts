import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const SITE_DIST = path.join(DOCS_DIST, "site");

describe("checkpoint 5 -- self-generating documentation, manifests, examples, and 4-theme showcase", () => {
  it("generates enriched AgentComponentRecord manifests and Markdown references for all 104 components", () => {
    const docsManifestPath = path.join(DOCS_DIST, "docs-manifest.json");
    assert.equal(fs.existsSync(docsManifestPath), true, "docs-manifest.json must exist");

    const summary = JSON.parse(fs.readFileSync(docsManifestPath, "utf8")) as {
      componentCount: number;
      tokenCount: number;
      lifecycleHookCount: number;
      contractOperationCount: number;
      exampleCount: number;
    };
    assert.equal(summary.componentCount, 104);
    assert.equal(summary.tokenCount, 126);
    assert.equal(summary.lifecycleHookCount, 4);
    assert.equal(summary.contractOperationCount, 5);
    assert.equal(summary.exampleCount, 6);

    const buttonRecord = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "dist", "manifests", "Button.json"), "utf8")
    ) as {
      component: string;
      category: string;
      element: string;
      refType: string;
      accessibility: { role?: string; nativeSemantics: string };
      styles: { rootClass: string; modifiers: string[]; runtimeGeneration: boolean };
    };
    assert.equal(buttonRecord.component, "Button");
    assert.equal(buttonRecord.category, "actions");
    assert.equal(buttonRecord.element, "button");
    assert.equal(buttonRecord.refType, "HTMLButtonElement");
    assert.equal(buttonRecord.accessibility.role, "button");
    assert.equal(buttonRecord.styles.rootClass, "vui-button");
    assert.equal(buttonRecord.styles.runtimeGeneration, false);
    assert.equal(buttonRecord.styles.modifiers.includes("vui-button--primary"), true);

    // Compact REFERENCE.md stays strictly within approved 8192-byte ceiling
    const refMdBytes = fs.statSync(
      path.join(REPO_ROOT, "packages", "ui", "REFERENCE.md")
    ).size;
    assert.equal(
      refMdBytes <= 8192,
      true,
      `REFERENCE.md (${refMdBytes}B) must remain <= 8192B`
    );
  });

  it("renders all 4 showcase themes (verdant, editorial, expressive, dense) via SSR with zero inline styles and strict CSP", async () => {
    const workerPath = path.join(SITE_DIST, "edge-worker.js");
    assert.equal(fs.existsSync(workerPath), true, "Bundled edge-worker.js must exist");

    const workerMod = (await import(pathToFileURL(workerPath).href)) as {
      handleEdgeShowcaseRequest: (req: Request) => Promise<Response>;
    };

    for (const theme of ["verdant", "editorial", "expressive", "dense"] as const) {
      const res = await workerMod.handleEdgeShowcaseRequest(
        new Request(`http://127.0.0.1:8787/?theme=${theme}`)
      );
      assert.equal(res.status, 200);
      const csp = res.headers.get("content-security-policy") ?? "";
      assert.equal(csp.includes("style-src 'self'"), true);
      assert.equal(csp.includes("script-src 'self'"), true);

      const html = await res.text();
      assert.equal(html.includes(`data-vui-theme="${theme}"`), true);
      assert.equal(html.includes('style="'), false, `Zero inline style attributes allowed in ${theme}`);
      assert.equal(html.includes("Beautiful interfaces. Boring implementation."), true);
    }

    // Verify self-hosted WOFF2 fonts were staged and validated
    assert.equal(
      fs.existsSync(
        path.join(SITE_DIST, "fonts", "instrument-sans-latin-wght-normal.woff2")
      ),
      true
    );
    assert.equal(
      fs.existsSync(path.join(SITE_DIST, "fonts", "fraunces-latin-wght-normal.woff2")),
      true
    );
  });

  it("renders all 6 executable typed examples to honest semantic HTML with zero inline styles", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const examplesMod = (await import(
      pathToFileURL(path.join(DOCS_DIST, "examples-bundle.js")).href
    )) as {
      EXAMPLE_REGISTRY: ReadonlyArray<{
        id: string;
        title: string;
        render: () => import("react").ReactElement;
      }>;
    };

    assert.equal(examplesMod.EXAMPLE_REGISTRY.length, 6);
    for (const ex of examplesMod.EXAMPLE_REGISTRY) {
      const markup = renderToStaticMarkup(ex.render());
      assert.equal(markup.length > 40, true, `Example ${ex.id} must render non-empty HTML`);
      assert.equal(markup.includes('style="'), false, `Example ${ex.id} must have zero inline styles`);
      assert.equal(markup.includes("vui-"), true, `Example ${ex.id} must emit kebab-case .vui-* classes`);
    }
  });
});

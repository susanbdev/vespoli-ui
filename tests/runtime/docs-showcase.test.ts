import assert from "node:assert/strict";
import { hash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { GeneratedDocsSummary } from "../../packages/docs/src/generator.ts";
import type {
  AgentComponentRecord,
  FontManifestDoc,
  ManifestDoc,
  TokenManifestDoc
} from "../../packages/styled-compiler/src/manifests.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const SITE_DIST = path.join(DOCS_DIST, "site");

function readJson<T>(...segments: string[]): T {
  return JSON.parse(fs.readFileSync(path.join(...segments), "utf8")) as T;
}

describe("checkpoint 5 -- self-generating documentation, manifests, examples, and 4-theme showcase", () => {
  it("generates enriched manifests and Markdown references for every component", () => {
    const summary = readJson<GeneratedDocsSummary>(DOCS_DIST, "docs-manifest.json");
    const manifest = readJson<ManifestDoc>(REPO_ROOT, "dist", "manifest.json");
    const tokens = readJson<TokenManifestDoc>(REPO_ROOT, "dist", "tokens-manifest.json");
    const lifecycle = readJson<{ hooks: unknown[] }>(
      REPO_ROOT, "packages", "lifecycle", "dist", "manifest.json"
    );
    const contracts = readJson<{ referenceContract: { operations: unknown[] } }>(
      REPO_ROOT, "packages", "contracts", "dist", "manifest.json"
    );
    assert.equal(summary.componentCount, manifest.components.length);
    assert.equal(summary.tokenCount, tokens.tokens.length);
    assert.equal(summary.lifecycleHookCount, lifecycle.hooks.length);
    assert.equal(summary.contractOperationCount, contracts.referenceContract.operations.length);

    const references = manifest.components.map(({ name }) => `reference/components/${name}.md`);
    assert.deepEqual(
      summary.generatedFiles.filter((file) => file.startsWith("reference/components/")).sort(),
      references.sort()
    );
    for (const { name, tag, namespace, importPath } of manifest.components) {
      const rootRecord = readJson<AgentComponentRecord>(REPO_ROOT, "dist", "manifests", `${name}.json`);
      const docsRecord = readJson<AgentComponentRecord>(DOCS_DIST, "manifests", `${name}.json`);
      assert.deepEqual(docsRecord, rootRecord, name);
      assert.equal(docsRecord.component, name);
      assert.equal(docsRecord.element, tag.replace(/^<|>$/g, ""));
      assert.equal(docsRecord.styles.rootClass, namespace);
      assert.equal(docsRecord.import, importPath);
      assert.equal(docsRecord.styles.runtimeGeneration, false);
      const markdown = fs.readFileSync(path.join(DOCS_DIST, `reference/components/${name}.md`), "utf8");
      assert.ok(markdown.startsWith(`# ${name}\n`), name);
      assert.ok(markdown.includes(importPath), name);
    }

    const buttonRecord = readJson<AgentComponentRecord>(REPO_ROOT, "dist", "manifests", "Button.json");
    assert.equal(buttonRecord.component, "Button");
    assert.equal(buttonRecord.category, "actions");
    assert.equal(buttonRecord.element, "button");
    assert.equal(buttonRecord.refType, "HTMLButtonElement");
    assert.equal(buttonRecord.accessibility.role, "button");
    assert.equal(buttonRecord.styles.rootClass, "vui-button");
    assert.equal(buttonRecord.styles.runtimeGeneration, false);
    assert.equal(buttonRecord.styles.modifiers.includes("vui-button--primary"), true);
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

    const { fonts } = readJson<FontManifestDoc>(REPO_ROOT, "dist", "font-manifest.json");
    assert.deepEqual(fonts.map(({ id }) => id), ["vui-glyphs", "instrument-sans-latin", "fraunces-latin"]);
    assert.equal(new Set(fonts.map(({ sha256 }) => sha256)).size, fonts.length);
    for (const font of fonts) {
      const siteFile = font.optional ? `${font.id}-wght-normal.woff2` : font.fileName;
      const bytes = fs.readFileSync(path.join(SITE_DIST, "fonts", siteFile));
      assert.equal(bytes.length, font.bytes, siteFile);
      assert.equal(hash("sha256", bytes), font.sha256, siteFile);
    }
  });

  it("renders every documented typed example to honest semantic HTML with zero inline styles", async () => {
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

    const summary = readJson<GeneratedDocsSummary>(DOCS_DIST, "docs-manifest.json");
    const index = fs.readFileSync(path.join(DOCS_DIST, "reference", "INDEX.md"), "utf8");
    const exampleIds = examplesMod.EXAMPLE_REGISTRY.map(({ id }) => id);
    const documentedIds = [...index.matchAll(/^- `([^`]+)` \(`packages\/docs\/src\/examples\.tsx`\)$/gm)]
      .map((match) => match[1]);
    assert.equal(summary.exampleCount, exampleIds.length);
    assert.equal(new Set(exampleIds).size, exampleIds.length);
    assert.deepEqual(documentedIds.sort(), exampleIds.sort());
    for (const ex of examplesMod.EXAMPLE_REGISTRY) {
      const markup = renderToStaticMarkup(ex.render());
      assert.equal(markup.length > 40, true, `Example ${ex.id} must render non-empty HTML`);
      assert.equal(markup.includes('style="'), false, `Example ${ex.id} must have zero inline styles`);
      assert.equal(markup.includes("vui-"), true, `Example ${ex.id} must emit kebab-case .vui-* classes`);
    }
  });
});

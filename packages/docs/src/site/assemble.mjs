import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { parseExamples } from "./examples.mjs";
import {
  Empty, Heading, Input, List, ListItem, Paragraph
} from "@susanbdev/ui";
import { checkedPath } from "../benchmarks/io.mjs";
import { renderLocalLink as link, renderPage } from "./page.mjs";
import {
  UI_CATEGORIES, buildSidebarGroups, classifyComponent, describeComponent,
  formatFootprint, slugifyHeading
} from "./navigation.mjs";
import { buildSamplePngBytes, renderComponentPreview } from "./previews.mjs";
import { buildCompilerPages, buildOverviewPage, buildRouterPages, buildStatePages } from "./modules.mjs";
import { buildReferenceContent } from "./reference-page.mjs";
import { buildCookbookIndex, buildCookbookRecipePage } from "./cookbook-page.mjs";
import { FOUNDATION_ORDER, resolveComponentStylesheets } from "../../../styled-compiler/src/style-retention.ts";
import { EXAMPLE_REGISTRY } from "../../dist/examples-bundle.js";

const dist = "packages/docs/dist";
const siteAssets = [
  "styles.css",
  "fonts/vui-glyphs.woff2",
  "fonts/instrument-sans-latin-wght-normal.woff2",
  "fonts/fraunces-latin-wght-normal.woff2",
  "benchmarks/index.html",
  "benchmarks/controls.mjs",
  "benchmarks/qualification.json",
  "benchmarks/evidence.json",
  "benchmarks/race-lane.html",
  "benchmarks/race-lane.js"
];
const componentReference = /^reference\/components\/([A-Z][A-Za-z0-9]*)\.md$/;
const SAFE_ROUTE = /^(?:|[a-z0-9-]+(?:\/[a-z0-9-]+)*\/)$/;
const SAFE_EXAMPLE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_SEARCH_HREF = /^(?:\.\/|[A-Za-z0-9_-][A-Za-z0-9_./-]*)$/;
const SUBPATH_REEXPORT = /from\s+"(\.\.\/[^"]+)"/;

const renderList = (items, className) => h(List, { className }, items.map((item, index) => h(ListItem, { key: index }, item)));
const formatImports = (record) => [
  `import { ${record.component} } from "${record.import}";`,
  ...resolveComponentStylesheets([record.component], { foundations: FOUNDATION_ORDER })
    .map((asset) => `import "${asset}";`)
].join("\n");
const renderHeading = (title) => h(Heading, { level: 2, id: slugifyHeading(title) }, title);
const renderParagraph = (text) => h(Paragraph, null, text);

function resolveComponentJsAsset(readFile, name, sizes) {
  const shim = readFile(`dist/esm/subpaths/${name}.js`).toString("utf8");
  const match = SUBPATH_REEXPORT.exec(shim);
  const targetPath = match ? `esm/${match[1].slice(3)}` : `esm/subpaths/${name}.js`;
  const targetAsset = sizes.get(targetPath);
  assert.ok(targetAsset, `Missing compiled JS asset ${targetPath} for ${name}`);
  return targetAsset;
}

function buildVisualDirectory({ names, recordsByName, sizes, readFile, prefix }) {
  const counts = new Map(UI_CATEGORIES.map((c) => [c.id, 0]));
  for (const name of names) {
    const cat = classifyComponent(name);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  const catLabel = new Map(UI_CATEGORIES.map((c) => [c.id, c.label]));

  const filterBar = h("section", { className: "docs-filter-bar", "aria-label": "Filter UI components" },
    h("div", { className: "docs-filter-row" },
      h("label", { htmlFor: "catalog-filter", className: "docs-sr-only" }, "Filter components by name, element, or description"),
      h(Input, {
        id: "catalog-filter",
        className: "docs-filter-input",
        type: "search",
        placeholder: `Filter ${names.length} primitives (e.g. Button, Dialog, Table, Canvas)...`,
        autoComplete: "off"
      }),
      h("p", { id: "catalog-count", className: "docs-filter-count", role: "status", "aria-live": "polite" },
        `Showing ${names.length} of ${names.length} components`)
    ),
    h("div", { className: "docs-chip-bar", role: "group", "aria-label": "Filter by category" },
      h("button", {
        type: "button",
        className: "docs-cat-chip",
        "data-category": "all",
        "aria-pressed": "true"
      }, `All (${names.length})`),
      ...UI_CATEGORIES.map((cat) =>
        h("button", {
          key: cat.id,
          type: "button",
          className: "docs-cat-chip",
          "data-category": cat.id,
          "aria-pressed": "false"
        }, `${cat.label} (${counts.get(cat.id) ?? 0})`)
      )
    )
  );

  const grid = h("div", { id: "catalog-grid", className: "docs-card-grid" },
    ...names.map((name) => {
      const record = recordsByName.get(name);
      const catId = classifyComponent(name);
      const css = sizes.get(record.styles.cssAsset.replace(/^@susanbdev\/ui\//, ""));
      const js = resolveComponentJsAsset(readFile, name, sizes);
      const gzipBytes = (css?.gzipBytes ?? 0) + (js?.gzipBytes ?? 0);
      const summary = describeComponent(name, record.element);
      return h("article", {
        key: name,
        className: "docs-comp-card",
        "data-name": name,
        "data-element": record.element,
        "data-category": catId,
        "data-category-label": catLabel.get(catId) ?? catId,
        "data-summary": summary
      },
      h("div", { className: "docs-card-stage", "aria-hidden": "true", inert: true },
        h("div", { className: "docs-card-stage-inner" },
          renderComponentPreview(name, { prefix, keyPrefix: "dir", interactive: false })
        )
      ),
      h("div", { className: "docs-card-footer" },
        h("div", { className: "docs-card-head" },
          link(`../reference/${name}.html`, name, { className: "docs-comp-link" }),
          h("span", { className: "docs-size-pill" }, formatFootprint(gzipBytes))
        ),
        h("p", { className: "docs-card-summary" }, summary)
      ));
    })
  );

  const emptyState = h(Empty, { id: "catalog-empty", hidden: true },
    h(Paragraph, { muted: true }, "No components match that filter. Clear the search query or select All."));

  return [filterBar, grid, emptyState];
}

export function assembleSite(root, write) {
  const readFile = (path) => readFileSync(checkedPath(root, path, "file"));
  const readDocsAsset = (path) => readFile(`${dist}/${path}`);
  const parseDocsJson = (path) => JSON.parse(readDocsAsset(path));
  const manifest = parseDocsJson("docs-manifest.json");
  const rootPkg = JSON.parse(readFile("package.json").toString("utf8"));
  const versionLabel = `v${rootPkg.version || "1.0.0"}`;

  const names = manifest.generatedFiles.flatMap((file) => componentReference.exec(file)?.[1] ?? []).sort();
  assert.ok(names.length > 0 && names.length === manifest.componentCount);
  assert.equal(new Set(names).size, names.length);

  const recordsByName = new Map();
  for (const name of names) {
    const record = parseDocsJson(`manifests/${name}.json`);
    assert.equal(record.component, name);
    recordsByName.set(name, record);
  }
  assert.ok(recordsByName.has("Button"), "Button manifest is required for overview quickstart.");

  const references = ["INDEX", "tokens", "lifecycle", "data", "contracts"];
  const examples = parseExamples(readFile("packages/docs/src/examples.tsx").toString("utf8")).map((entry, index) => {
    const example = EXAMPLE_REGISTRY[index];
    assert.equal(example?.id, entry.id);
    assert.match(entry.id, SAFE_EXAMPLE_ID);
    return { ...example, ...entry };
  });
  assert.equal(examples.length, EXAMPLE_REGISTRY.length);
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length);

  const sizes = new Map(JSON.parse(readFile("dist/asset-manifest.json")).assets.map((entry) => [entry.path, entry]));
  const navContext = { componentNames: names, examples };

  const emitPage = (route, {
    title, eyebrow, lead, section, activeRoute, toc = [], children, scripts = [], layout = "docs",
    allowFrames = false, allowWorkers = false
  }) => {
    assert.match(route, SAFE_ROUTE, `Invalid docs route: ${route}`);
    const depth = route === "" ? 0 : route.split("/").length - 1;
    const prefix = "../".repeat(depth);
    const sidebar = buildSidebarGroups(section, navContext);
    write(route + "index.html", renderPage({
      title, eyebrow, lead, prefix, section, activeRoute: activeRoute ?? (route || "./"), sidebar, toc, layout,
      scripts, allowFrames, allowWorkers, versionLabel, componentCount: names.length, children
    }));
  };

  for (const asset of siteAssets) write(asset, readDocsAsset(`site/${asset}`));
  for (const scriptName of ["shell.mjs", "catalog.mjs", "reference.mjs"]) {
    write(scriptName, readFile(`packages/docs/src/site/${scriptName}`));
  }
  write("preview-sample.png", buildSamplePngBytes());
  write("fonts/COPYRIGHT.txt", readFile("dist/fonts/COPYRIGHT.txt"));
  write("THIRD_PARTY.md", readFile("THIRD_PARTY.md"));
  for (const name of references) write(`reference/${name}.md`, readDocsAsset(`reference/${name}.md`));

  // Overview (/docs/)
  const evidence = parseDocsJson("site/benchmarks/evidence.json");
  const stateBundles = evidence.stateBundles;
  const overview = buildOverviewPage({
    componentCount: names.length,
    buttonImports: formatImports(recordsByName.get("Button")),
    stateBundles
  });
  emitPage("", { ...overview, section: "" });

  // Visual Component Directory at canonical /docs/ui/ and preserved /docs/components/
  const dirToc = [
    { id: "catalog-grid", label: `All ${names.length} primitives`, level: 2 }
  ];
  for (const route of ["ui/", "components/"]) {
    emitPage(route, {
      title: "UI Primitives Directory",
      eyebrow: `Submodule 1 of 4 -- @susanbdev/ui (${names.length} primitives)`,
      lead: "Every card renders the actual live @susanbdev/ui component inside a dot-grid preview stage with its compiled gzipped CSS+JS module footprint. Click any card for live prop knobs and variants.",
      section: "ui/",
      activeRoute: "ui/",
      toc: dirToc,
      scripts: ["../catalog.mjs"],
      children: buildVisualDirectory({ names, recordsByName, sizes, readFile, prefix: "../" })
    });
  }

  // Submodule 2: State (/docs/state/*)
  const statePages = buildStatePages({ stateBundles });
  for (const spec of statePages) {
    emitPage(spec.route, { ...spec, section: "state/" });
  }

  // Submodule 3: Router (/docs/router/*)
  const routerPages = buildRouterPages();
  for (const spec of routerPages) {
    emitPage(spec.route, { ...spec, section: "router/" });
  }

  // Submodule 4: Compiler (/docs/compiler/*)
  const compilerPages = buildCompilerPages();
  for (const spec of compilerPages) {
    emitPage(spec.route, { ...spec, section: "compiler/" });
  }

  // Foundations (/docs/foundations/)
  emitPage("foundations/", {
    title: "Foundations",
    eyebrow: "Design Tokens, Typography & 12-Column Grid",
    lead: "Use static design tokens and the 12-column CSS Grid to compose accessible Carbon Slate dark and light surfaces under strict CSP.",
    section: "",
    toc: [{ id: "references-and-notices", label: "References and notices", level: 2 }],
    children: [
      renderHeading("References and notices"),
      renderParagraph("Use design tokens and the 12-column grid to compose consistent layouts. Use lifecycle primitives to coordinate pending, reveal, and recovery states."),
      renderList([
        link("../reference/tokens.md", "Generated design tokens"),
        link("../fonts/COPYRIGHT.txt", "Font licenses and attribution"),
        link("../THIRD_PARTY.md", "Third-party notices"),
        link("../reference/lifecycle.md", "Generated lifecycle and motion reference"),
        link("../cookbook/editorial-typography/", "Responsive layout and typography recipe")
      ])
    ]
  });

  // Architecture (/docs/architecture/)
  const authority = readFile("AGENTS.md").toString("utf8");
  const startIdx = authority.indexOf("## 2.");
  const endIdx = authority.indexOf("## 3.");
  assert.ok(startIdx >= 0 && endIdx > startIdx, "AGENTS.md must contain bounded ## 2. and ## 3. sections.");
  const laws = authority.slice(startIdx, endIdx).trim();
  const lawItems = Array.from(laws.matchAll(/^\d\. \*\*(Law \d -- .+?)\*\*/gm), (match) => match[1]);
  assert.equal(lawItems.length, 7, "AGENTS.md must enumerate all seven architectural laws.");
  write("reference/architecture.md", laws + "\n");
  emitPage("architecture/", {
    title: "Architecture",
    eyebrow: "Seven Architectural Laws",
    lead: "Vespoli primitives render semantic native HTML elements while the compiler extracts all styles ahead of time for strict CSP.",
    section: "",
    toc: [
      { id: "seven-architectural-laws", label: "Seven architectural laws", level: 2 },
      { id: "canonical-references", label: "Canonical references", level: 2 }
    ],
    children: [
      renderParagraph("Vespoli UI primitives render semantic native elements. The compiler extracts styles ahead of time for server rendering with a strict CSP."),
      renderHeading("Seven architectural laws"),
      renderList(lawItems),
      renderHeading("Canonical references"),
      renderList([
        link("../reference/architecture.md", "Canonical architectural laws"),
        link("../reference/INDEX.md", "Generated reference index"),
        link("../reference/data.md", "Generated data reference"),
        link("../reference/contracts.md", "Generated contract reference")
      ])
    ]
  });

  // Full-Stack Ecosystem Cookbook (/docs/cookbook/ and /docs/cookbook/<id>/)
  const cookbookIndex = buildCookbookIndex(examples);
  emitPage("cookbook/", { ...cookbookIndex, section: "cookbook/" });

  const enhancements = {
    "account-settings-form": "account.mjs",
    "operations-dashboard": "dashboard.mjs",
    "telemetry-canvas": "canvas.mjs"
  };
  for (const example of examples) {
    const recipe = buildCookbookRecipePage(example);
    const extraScript = enhancements[example.id];
    const scripts = extraScript ? [`../${extraScript}`, "../playground.mjs"] : ["../playground.mjs"];
    emitPage(`cookbook/${example.id}/`, {
      ...recipe,
      section: "cookbook/",
      scripts,
      allowWorkers: example.id === "telemetry-canvas"
    });
  }
  write("cookbook/examples.tsx", readFile("packages/docs/src/examples.tsx"));
  write("cookbook/canvas.mjs", readDocsAsset("site/canvas.mjs"));
  write("cookbook/canvas-worker.mjs", readDocsAsset("site/canvas-worker.mjs"));
  write("cookbook/playground.mjs", readDocsAsset("site/cookbook-playground.mjs"));
  for (const name of ["account.mjs", "dashboard.mjs"]) {
    write(`cookbook/${name}`, readFile(`packages/docs/src/site/${name}`));
  }

  // Live Interactive Reference Pages (/docs/reference/<Name>.html)
  const compiledClasses = new Set();
  for (const match of readFile("dist/styles.css").toString("utf8").matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g)) {
    compiledClasses.add(match[1]);
  }
  const uiSidebar = buildSidebarGroups("ui/", navContext);
  for (const name of names) {
    const record = recordsByName.get(name);
    write(`reference/components/${name}.md`, readDocsAsset(`reference/components/${name}.md`));
    const relatedExamples = examples.filter(({ tags }) => tags.has(name));
    const cssAssetInfo = sizes.get(record.styles.cssAsset.replace(/^@susanbdev\/ui\//, ""));
    const jsAssetInfo = resolveComponentJsAsset(readFile, name, sizes);
    const refPage = buildReferenceContent({
      record,
      importSnippet: formatImports(record),
      cssAssetInfo,
      jsAssetInfo,
      relatedExamples,
      compiledClasses
    });
    write(`reference/${name}.html`, renderPage({
      title: refPage.title,
      eyebrow: refPage.eyebrow,
      lead: refPage.lead,
      prefix: "../",
      section: "ui/",
      activeRoute: `reference/${name}.html`,
      sidebar: uiSidebar,
      toc: refPage.toc,
      scripts: ["../reference.mjs"],
      versionLabel,
      componentCount: names.length,
      children: refPage.children
    }));
  }

  // Instant Cmd+K Search Index (/docs/search-index.json)
  const searchEntries = [
    { title: "Ecosystem Overview", href: "./", module: "Overview", summary: "4-submodule Vespoli React stack" },
    { title: `UI Primitives Directory (${names.length})`, href: "ui/", module: "UI", summary: `Visual 3-column catalog of all ${names.length} stateless primitives` },
    { title: "Performance Benchmarks & Live Race Arena", href: "benchmarks/", module: "Benchmarks", summary: "Submodule benchmarks across ui, state, router, compiler + live iframe race" },
    { title: "Full-Stack Ecosystem Cookbook", href: "cookbook/", module: "Cookbook", summary: "Interactive split-pane TSX/SCSS recipes with 1.3s debounce" },
    { title: "Foundations & Design Tokens", href: "foundations/", module: "Foundations", summary: `${manifest.tokenCount} CSS/SCSS tokens, WOFF2 fonts, 12-column grid` },
    { title: "Seven Architectural Laws", href: "architecture/", module: "Architecture", summary: "Stateless primitives, zero runtime CSS, zero SVG, strict CSP" },
    ...statePages.map((p) => ({ title: p.title, href: p.route, module: "State", summary: p.lead })),
    ...routerPages.map((p) => ({ title: p.title, href: p.route, module: "Router", summary: p.lead })),
    ...compilerPages.map((p) => ({ title: p.title, href: p.route, module: "Compiler", summary: p.lead })),
    ...examples.map((ex) => ({ title: ex.title, href: `cookbook/${ex.id}/`, module: "Cookbook", category: ex.category, summary: "Live debounced TSX/SCSS recipe" })),
    ...names.map((name) => {
      const record = recordsByName.get(name);
      return {
        title: name,
        href: `reference/${name}.html`,
        module: "UI",
        category: classifyComponent(name),
        summary: `<${record.element}> -- ${describeComponent(name, record.element)}`
      };
    })
  ];
  for (const entry of searchEntries) {
    assert.ok(
      SAFE_SEARCH_HREF.test(entry.href) && !entry.href.includes("..") && !entry.href.includes("//"),
      `Unsafe search index href: ${entry.href}`
    );
  }
  write("search-index.json", JSON.stringify(searchEntries) + "\n");
}

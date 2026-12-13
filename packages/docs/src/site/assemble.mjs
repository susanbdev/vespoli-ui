import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { parseExamples } from "./examples.mjs";
import { Badge, Card, CodeBlock, Disclosure, Heading, Link, List, ListItem, Paragraph, Stack, Summary } from "vespoli-ui";
import { checkedPath } from "../benchmarks/io.mjs";
import { renderPage } from "./page.mjs";
import { FOUNDATION_ORDER, resolveComponentStylesheets } from "../../../styled-compiler/src/style-retention.ts";
import { EXAMPLE_REGISTRY } from "../../dist/examples-bundle.js";

const dist = "packages/docs/dist";
const assets = [
  "styles.css", "fonts/vui-glyphs.woff2", "fonts/instrument-sans-latin-wght-normal.woff2",
  "fonts/fraunces-latin-wght-normal.woff2", "benchmarks/index.html",
  "benchmarks/controls.mjs", "benchmarks/qualification.json"
];
const componentReference = /^reference\/components\/([A-Z][A-Za-z0-9]*)\.md$/;
const link = (href, label) => h(Link, { href }, label);
const list = (items, className) => h(List, { className }, items.map((item, index) => h(ListItem, { key: index }, item)));
const code = (text) => h("code", null, text);
const block = (text) => h(CodeBlock, null, code(text));
const imports = (record) => [`import { ${record.component} } from "${record.import}";`,
  ...resolveComponentStylesheets([record.component], { foundations: FOUNDATION_ORDER })
    .map((asset) => `import "${asset}";`)].join("\n");
const heading = (title) => h(Heading, { level: 2 }, title);
const paragraph = (text) => h(Paragraph, null, text);

export function assembleSite(root, write) {
  const read = (path) => readFileSync(checkedPath(root, path, "file"));
  const docsRead = (path) => read(`${dist}/${path}`);
  const json = (path) => JSON.parse(docsRead(path));
  const manifest = json("docs-manifest.json");
  const names = manifest.generatedFiles.flatMap((file) => componentReference.exec(file)?.[1] ?? []).sort();
  assert.ok(names.length > 0 && names.length === manifest.componentCount);
  assert.equal(new Set(names).size, names.length);
  const references = ["INDEX", "tokens", "lifecycle", "data", "contracts"];
  const examples = parseExamples(read("packages/docs/src/examples.tsx").toString("utf8")).map((entry, index) => {
    const example = EXAMPLE_REGISTRY[index];
    assert.equal(example?.id, entry.id);
    return { ...example, ...entry };
  });
  assert.equal(examples.length, EXAMPLE_REGISTRY.length);
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length);
  const sizes = new Map(JSON.parse(read("dist/asset-manifest.json")).assets.map((entry) => [entry.path, entry]));
  const page = (path, title, section, children, scripts) =>
    write(path + "index.html", renderPage({ title, prefix: "../".repeat(path.split("/").length - 1), section, children, scripts }));

  for (const asset of assets) write(asset, docsRead(`site/${asset}`));
  write("fonts/COPYRIGHT.txt", read("dist/fonts/COPYRIGHT.txt"));
  write("THIRD_PARTY.md", read("THIRD_PARTY.md"));
  for (const name of references) write(`reference/${name}.md`, docsRead(`reference/${name}.md`));
  page("", "Build interfaces with Vespoli UI", "", [
    paragraph("Compose stateless React primitives with semantic HTML, static styles, and a strict content security policy."),
    heading("Render a button"),
    paragraph("Use React 18.3 or 19 with the compiled package. Load the shared stylesheet once in your application entry."),
    block('import "vespoli-ui/styles.css";\nimport { Button } from "vespoli-ui";\n\nexport function Save() {\n  return <Button type="submit">Save changes</Button>;\n}'),
    heading("Choose styles for a smaller build"),
    paragraph("For component-level CSS, replace the shared stylesheet with the complete dependency list from each component page. Keep these imports in order."),
    block(imports(json("manifests/Button.json"))),
    heading("Build a working screen"),
    paragraph("Start with the account settings form for labels, validation and focus. Use the dashboard to see table updates and the telemetry example for a canvas worker."),
    paragraph(link("cookbook/account-settings-form/", "Try the account settings form")),
    paragraph(link("components/", `Browse all ${names.length} components`)),
    paragraph(link("cookbook/", "Explore working recipes"))
  ]);
  page("components/", "Components", "components/", list(names.map((name) => link(`../reference/${name}.html`, name)), "docs-catalog"));
  page("foundations/", "Foundations", "foundations/", [
    paragraph("Use design tokens and the 12-column grid to compose consistent layouts. Use lifecycle primitives to coordinate pending, reveal, and recovery states."),
    list([link("../reference/tokens.md", "Generated design tokens"),
      link("../fonts/COPYRIGHT.txt", "Font licenses and attribution"),
      link("../THIRD_PARTY.md", "Third-party notices"),
      link("../reference/lifecycle.md", "Generated lifecycle and motion reference"),
      link("../cookbook/editorial-typography/", "Responsive layout and typography recipe")])
  ]);
  const authority = read("AGENTS.md").toString("utf8");
  const laws = authority.slice(authority.indexOf("## 2."), authority.indexOf("## 3.")).trim();
  write("reference/architecture.md", laws + "\n");
  page("architecture/", "Architecture", "architecture/", [
    paragraph("Vespoli UI primitives render semantic native elements. The compiler extracts styles ahead of time for server rendering with a strict CSP."),
    heading("Seven architectural laws"), list(Array.from(laws.matchAll(/^\d\. \*\*(Law \d -- .+?)\*\*/gm), (match) => match[1])),
    list([link("../reference/architecture.md", "Canonical architectural laws"),
      link("../reference/INDEX.md", "Generated reference index"),
      link("../reference/data.md", "Generated data reference"),
      link("../reference/contracts.md", "Generated contract reference")])
  ]);
  page("cookbook/", "Cookbook", "cookbook/", [
    paragraph("These previews are rendered on the server using the executable examples. Controls that require application state show the fixture's initial state."),
    list(examples.map((example) => link(`${example.id}/`, example.title)))
  ]);
  for (const example of examples) {
    const enhancements = {
      "account-settings-form": "account.mjs", "operations-dashboard": "dashboard.mjs",
      "telemetry-canvas": "canvas.mjs"
    };
    const script = enhancements[example.id];
    page(`cookbook/${example.id}/`, example.title, "cookbook/", [
      h(Card, null, h(Stack, { gap: 3 }, heading("Preview"), h("div", { className: "docs-preview" }, example.render()))),
      h(Disclosure, null, h(Summary, null, "View fixture source"), block(example.source)),
      paragraph(link("../examples.tsx", "Complete fixture source"))
    ], script ? [`../${script}`] : []);
  }
  write("cookbook/examples.tsx", read("packages/docs/src/examples.tsx"));
  write("cookbook/canvas.mjs", docsRead("site/canvas.mjs"));
  write("cookbook/canvas-worker.mjs", docsRead("site/canvas-worker.mjs"));
  for (const name of ["account.mjs", "dashboard.mjs"]) {
    write(`cookbook/${name}`, read(`packages/docs/src/site/${name}`));
  }
  for (const name of names) {
    const record = json(`manifests/${name}.json`);
    assert.equal(record.component, name);
    write(`reference/components/${name}.md`, docsRead(`reference/components/${name}.md`));
    const related = examples.filter(({ tags }) => tags.has(name));
    const css = sizes.get(record.styles.cssAsset.replace(/^vespoli-ui\//, ""));
    const children = [
      h(Badge, { tone: "neutral" }, record.category),
      paragraph(code(`<${record.element}>`)),
      block(imports(record)),
      css && paragraph(`Stylesheet size: ${css.bytes} bytes`),
      heading("Props"),
      list([code(record.inheritedAttributes), ...record.props.map((prop) =>
        h("span", null, code(prop.name), " ", code(prop.type), prop.required ? " (required)" : ""))]),
      record.variants.length > 0 && heading("Static variants"),
      record.variants.length > 0 && list(record.variants.map((variant) =>
        h("span", null, code(variant.name), " ", variant.values.join(", ")))),
      heading("Accessibility"), paragraph(record.accessibility.nativeSemantics),
      related.length > 0 && heading("Examples"),
      related.length > 0 && list(related.map(({ id, title }) => link(`../cookbook/${id}/`, title))),
      paragraph(link(`components/${name}.md`, "Full generated reference"))
    ];
    write(`reference/${name}.html`, renderPage({ title: name, prefix: "../", section: "components/", children }));
  }
}

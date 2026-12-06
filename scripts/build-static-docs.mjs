import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkedPath, writeOutput } from "../packages/docs/src/benchmarks/io.mjs";
import { identifySource } from "../packages/docs/src/benchmarks/report.mjs";

const docs = "packages/docs/dist";
const supportReferences = [
  ["INDEX", "Index"], ["tokens", "Design tokens"], ["lifecycle", "Lifecycle"],
  ["data", "Data"], ["contracts", "Contracts"]
];
const siteAssets = [
  "styles.css",
  "fonts/vui-glyphs.woff2",
  "fonts/instrument-sans-latin-wght-normal.woff2",
  "fonts/fraunces-latin-wght-normal.woff2",
  "benchmarks/index.html",
  "benchmarks/controls.mjs",
  "benchmarks/dashboard.css"
];
const componentReference = /^reference\/components\/([A-Z][A-Za-z0-9]*)\.md$/;
const htmlCharacters = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => htmlCharacters[char]);
const link = (href, label) => `<a class="vui-link" href="${escape(href)}">${escape(label)}</a>`;
const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
const code = (value) => `<code>${escape(value)}</code>`;

function document(title, style, body) {
  return `<!doctype html>
<html lang="en" data-vui-theme="verdant" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
<title>${escape(title)}</title>
<link rel="stylesheet" href="${escape(style)}">
</head>
<body>
<main class="vui-container">
<h1>${escape(title)}</h1>
${body}
</main>
</body>
</html>
`;
}

function componentPage(name, record) {
  const props = record.props.map((prop) =>
    `${code(prop.name)} ${code(prop.type)}${prop.required ? " (required)" : ""}`);
  const variants = record.variants.map((variant) =>
    `${code(variant.name)} ${escape(variant.values.join(", "))} ${code(variant.modifierClasses.join(", "))}`);
  return document(name, "../styles.css", [
    `<nav>${link("../", "Documentation")} / ${link("../benchmarks/", "Benchmarks")}</nav>`,
    `<p>${escape(record.category)} / ${code(`<${record.element}>`)} / ${code(`.${record.styles.rootClass}`)}</p>`,
    `<p>${code(`import { ${name} } from "${record.import}"`)}</p>`,
    `<p>${code(`vespoli-ui/${record.styles.cssAsset}`)}</p>`,
    `<h2>Props</h2>${props.length ? list(props) : `<p>${code(record.inheritedAttributes)}</p>`}`,
    variants.length ? `<h2>Static variants</h2>${list(variants)}` : "",
    `<h2>Accessibility</h2><p>${escape(record.accessibility.nativeSemantics)}</p>`,
    `<p>${link(`components/${name}.md`, "Full generated reference (Markdown)")}</p>`
  ].join("\n"));
}

function packageStaticDocs(repository, revision) {
  assert.match(revision, /^[a-f0-9]{40}$/);
  const read = (path) => readFileSync(checkedPath(repository, `${docs}/${path}`, "file"));
  const manifest = JSON.parse(read("docs-manifest.json"));
  const references = manifest.generatedFiles.flatMap((file) => {
    const match = componentReference.exec(file);
    return match ? [match[1]] : [];
  });
  assert.ok(references.length > 0 && references.length === manifest.componentCount);
  assert.equal(new Set(references).size, references.length);
  references.sort();

  const parent = checkedPath(repository, docs, "directory");
  const output = mkdtempSync(join(parent, "pages-"));
  const write = (path, data) => writeOutput(output, `docs/${path}`, data);
  try {
    writeOutput(output, ".nojekyll", "");
    for (const asset of siteAssets) write(asset, read(`site/${asset}`));
    for (const [name] of supportReferences) write(`reference/${name}.md`, read(`reference/${name}.md`));
    for (const name of references) {
      const record = JSON.parse(read(`manifests/${name}.json`));
      assert.equal(record.component, name);
      write(`reference/components/${name}.md`, read(`reference/components/${name}.md`));
      write(`reference/${name}.html`, componentPage(name, record));
    }
    write("index.html", document("Vespoli UI documentation", "styles.css", [
      `<nav>${link("benchmarks/", "Performance benchmarks")}</nav>`,
      `<p>Source revision ${code(revision)}</p>`,
      `<h2>Component reference</h2>${list(references.map((name) => link(`reference/${name}.html`, name)))}`,
      `<h2>Workspace reference</h2>${list(supportReferences.map(([name, label]) => link(`reference/${name}.md`, label)))}`
    ].join("\n")));
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const source = identifySource(root);
  assert.ok(source.clean && source.revision, "Use an exact, clean Git checkout to build the static docs.");
  await import("./refresh-benchmarks.mjs");
  assert.deepEqual(identifySource(root), source, "The source changed before static packaging.");
  const output = packageStaticDocs(root, source.revision);
  console.log(`Static docs and benchmarks built at ${relative(root, output)}/docs/.`);
}

// Live interactive /docs/reference/<Name>.html page renderer (zero inline styles, zero SVG, strict CSP).
import { createElement as h } from "react";
import {
  Badge, Checkbox, CodeBlock, HeaderCell, Heading, Input, List, ListItem,
  Paragraph, Switch, Table, TableBody, TableCell, TableHead, TableRow
} from "../../../ui/dist/esm/index.js";
import { renderLocalLink as link } from "./page.mjs";
import { classifyComponent, describeComponent, formatFootprint } from "./navigation.mjs";
import { renderComponentPreview, renderVariantShowcase } from "./previews.mjs";

const SIMPLE_TEXT_COMPONENTS = new Set([
  "Button", "Badge", "Chip", "DigestChip", "Link", "Label", "Legend",
  "FieldHint", "FieldError", "Heading", "Paragraph", "Quote", "Text",
  "Code", "Caption", "Summary", "Alert", "AlertBanner", "Notice",
  "ProofBadge", "Popover", "Tooltip", "Crumb", "Tab", "TabPanel",
  "MenuItem", "Option", "ListItem", "FacetItem", "HeaderCell", "TableCell"
]);
const SAFE_PROP_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

function tokenizeImportSnippet(source) {
  const lines = source.split("\n");
  const nodes = [];
  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) nodes.push("\n");
    const regex = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|\b(import|from|export|const|function|return)\b|([{}();,])|([A-Za-z_][A-Za-z0-9_]*)/g;
    let cursor = 0;
    let match;
    while ((match = regex.exec(line)) !== null) {
      if (match.index > cursor) nodes.push(line.slice(cursor, match.index));
      const [full, cmt, str, kw, punc, id] = match;
      const key = `${lineIdx}-${match.index}`;
      if (cmt) nodes.push(h("span", { key, className: "tok-cmt" }, cmt));
      else if (str) nodes.push(h("span", { key, className: "tok-str" }, str));
      else if (kw) nodes.push(h("span", { key, className: "tok-kw" }, kw));
      else if (punc) nodes.push(h("span", { key, className: "tok-punc" }, punc));
      else if (id) nodes.push(h("span", { key, className: "tok-id" }, id));
      else nodes.push(full);
      cursor = match.index + full.length;
    }
    if (cursor < line.length) nodes.push(line.slice(cursor));
  });
  return nodes;
}

function derivePropDefault(prop, variant) {
  if (prop.type === "boolean" || prop.type === "true | false") return "false";
  if (variant && variant.values.length > 0) {
    const first = variant.values[0];
    return /^\d+$/.test(first) ? first : `"${first}"`;
  }
  return prop.required ? "required" : "undefined";
}

function describeProp(prop, variant) {
  if (prop.description) return prop.description;
  const name = prop.name.replace(/^"|"$/g, "");
  if (name === "loading") return "Activates spatial pending state (data-loading + aria-busy) without spinners.";
  if (name === "compact") return "Reduces control height and horizontal padding for dense operational layouts.";
  if (name === "invalid") return "Marks control with aria-invalid and danger focus border semantics.";
  if (name === "variant") return "Selects the compiled static visual modifier class.";
  if (name === "tone" || name === "severity") return "Selects semantic status color and contrast token pair.";
  if (name === "mono") return "Applies the system monospace font stack with tabular numerals.";
  if (name === "aria-label") return "Accessible label required for icon-only interactive triggers.";
  if (variant && variant.values.length > 0) {
    return `Static CSS modifier supporting: ${variant.values.join(", ")}.`;
  }
  return `Typed ${prop.type} property forwarded cleanly with zero runtime style overhead.`;
}

function formatKebab(str) {
  return String(str).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

const DELEGATED_PREFIXES = new Map([
  ["IconButton", new Map([["variant", "vui-button"], ["compact", "vui-button"]])],
  ["AlertBanner", new Map([["severity", "vui-notice"]])],
  ["ProofBadge", new Map([["tone", "vui-badge"]])]
]);

function resolveModifierClass(component, rootClass, propName, value, isBool, compiledClasses) {
  let candidate = "";
  if (component === "Row" && propName === "gutter") {
    candidate = `vui-g-${value}`;
  } else if (component === "Row" && propName === "rowGutter") {
    candidate = `vui-gy-${value}`;
  } else if (component === "Container" && propName === "fluid") {
    if (value === "false") return null;
    candidate = value === "true" ? "vui-container--fluid" : `vui-container--fluid-${formatKebab(value)}`;
  } else if (component === "Form" && propName === "invalid") {
    candidate = value === "true" ? "vui-forms__danger" : "";
  } else {
    const prefix = DELEGATED_PREFIXES.get(component)?.get(propName) || rootClass;
    if (!prefix) return null;
    candidate = isBool
      ? (value === "true" ? `${prefix}--${formatKebab(propName)}` : "")
      : `${prefix}--${formatKebab(propName)}-${formatKebab(value)}`;
  }
  if (!candidate) return null;
  if (compiledClasses && !compiledClasses.has(candidate)) return null;
  return candidate;
}

function buildKnobSpecs(record, compiledClasses) {
  const component = record.component;
  const rootClass = record.styles?.rootClass ?? "";
  const variantByName = new Map((record.variants ?? []).map((v) => [v.name, v]));
  const specs = [];
  const seen = new Set();

  for (const prop of record.props ?? []) {
    const cleanName = prop.name.replace(/^"|"$/g, "");
    if (!SAFE_PROP_NAME.test(cleanName)) continue;
    if (cleanName === "buffer" || cleanName === "worker" || cleanName === "workerUrl" || cleanName === "data") continue;
    if (seen.has(cleanName)) continue;
    seen.add(cleanName);
    const variant = variantByName.get(cleanName);
    const literalValues = (variant?.values ?? []).filter((v) => /^[A-Za-z0-9_-]+$/.test(v));
    const hasModifiers = Array.isArray(variant?.modifierClasses) && variant.modifierClasses.length > 0;
    const isBool = prop.type === "boolean" || prop.type === "true | false" || (literalValues.length === 2 && literalValues.includes("true") && literalValues.includes("false"));

    if (isBool) {
      const resolved = hasModifiers
        ? resolveModifierClass(component, rootClass, cleanName, "true", true, compiledClasses)
        : null;
      const classMap = resolved ? { true: resolved } : {};
      specs.push({
        name: cleanName,
        kind: "boolean",
        defaultValue: false,
        classMap
      });
      continue;
    }
    if (literalValues.length > 0 && literalValues.length <= 8 && hasModifiers) {
      const classMap = {};
      for (const v of literalValues) {
        const resolved = resolveModifierClass(component, rootClass, cleanName, v, false, compiledClasses);
        if (resolved) classMap[v] = resolved;
      }
      const numeric = literalValues.every((v) => /^\d+$/.test(v));
      if (numeric && literalValues.length > 6) {
        specs.push({
          name: cleanName,
          kind: "number",
          defaultValue: Number(literalValues[0]),
          min: Number(literalValues[0]),
          max: Number(literalValues.at(-1)),
          classMap
        });
      } else {
        specs.push({
          name: cleanName,
          kind: "oneOf",
          options: literalValues,
          defaultValue: literalValues[0],
          classMap
        });
      }
      continue;
    }
    if (prop.type.includes("[]") || prop.type.includes("Set<") || cleanName.endsWith("Keys") || cleanName === "items") {
      specs.push({
        name: cleanName,
        kind: "many",
        options: ["ui", "state", "router", "compiler"],
        defaultValue: ["ui"],
        classMap: {}
      });
      continue;
    }
    if (prop.type.includes("number")) {
      specs.push({
        name: cleanName,
        kind: "number",
        defaultValue: cleanName === "level" ? 3 : cleanName === "maxDepth" ? 2 : 1,
        min: 0,
        max: 12,
        classMap: {}
      });
      continue;
    }
    if (prop.type.includes("string")) {
      specs.push({
        name: cleanName,
        kind: "string",
        defaultValue: cleanName === "summary" ? "1-20 of 104" : cleanName === "term" ? "Runtime CSS" : cleanName === "value" ? "0 B" : record.component,
        classMap: {}
      });
    }
  }

  if (SIMPLE_TEXT_COMPONENTS.has(record.component) && !seen.has("children") && !seen.has("label")) {
    specs.push({
      name: "label",
      kind: "string",
      defaultValue: record.component === "Button" ? "Deploy" : record.component,
      isTextContent: true,
      classMap: {}
    });
  }
  if ((record.element === "button" || record.element === "input" || record.element === "select" || record.element === "textarea") && !seen.has("disabled")) {
    specs.push({
      name: "disabled",
      kind: "boolean",
      defaultValue: false,
      isDomAttr: true,
      classMap: {}
    });
  }
  return specs.slice(0, 8);
}

function allocateUniqueId(base, usedIds) {
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function renderKnobControl(spec, usedIds) {
  const baseId = allocateUniqueId(`knob-${spec.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, usedIds);
  if (spec.kind === "boolean") {
    return h("div", { key: spec.name, className: "docs-knob-item" },
      h("span", { className: "docs-knob-title", "aria-hidden": "true" }, "boolean"),
      h("label", { htmlFor: baseId, className: "docs-knob-switch" },
        h(Switch, {
          id: baseId,
          "data-knob-name": spec.name,
          "data-knob-kind": "boolean",
          defaultChecked: Boolean(spec.defaultValue)
        }),
        h("span", null, spec.name)));
  }
  if (spec.kind === "oneOf") {
    return h("div", { key: spec.name, className: "docs-knob-item" },
      h("fieldset", { className: "docs-knob-fieldset" },
        h("legend", { className: "docs-knob-title" }, spec.name),
        h("div", { className: "docs-knob-options" },
          ...spec.options.map((option) => {
            const optId = allocateUniqueId(`${baseId}-${option.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, usedIds);
            return h("label", { key: option, htmlFor: optId, className: "docs-knob-radio" },
              h("input", {
                id: optId,
                type: "radio",
                name: baseId,
                value: option,
                defaultChecked: option === spec.defaultValue,
                "data-knob-name": spec.name,
                "data-knob-kind": "oneOf"
              }),
              h("span", null, option));
          }))));
  }
  if (spec.kind === "many") {
    return h("div", { key: spec.name, className: "docs-knob-item" },
      h("fieldset", { className: "docs-knob-fieldset" },
        h("legend", { className: "docs-knob-title" }, spec.name),
        h("div", { className: "docs-knob-options" },
          ...spec.options.map((option) => {
            const optId = allocateUniqueId(`${baseId}-${option}`, usedIds);
            return h("label", { key: option, htmlFor: optId, className: "docs-knob-radio" },
              h(Checkbox, {
                id: optId,
                value: option,
                defaultChecked: spec.defaultValue.includes(option),
                "data-knob-name": spec.name,
                "data-knob-kind": "many"
              }),
              h("span", null, option));
          }))));
  }
  if (spec.kind === "number") {
    return h("div", { key: spec.name, className: "docs-knob-item" },
      h("label", { htmlFor: baseId, className: "docs-knob-title" }, spec.name),
      h(Input, {
        id: baseId,
        type: "number",
        compact: true,
        min: spec.min,
        max: spec.max,
        defaultValue: String(spec.defaultValue),
        "data-knob-name": spec.name,
        "data-knob-kind": "number"
      }));
  }
  return h("div", { key: spec.name, className: "docs-knob-item" },
    h("label", { htmlFor: baseId, className: "docs-knob-title" }, spec.name),
    h(Input, {
      id: baseId,
      type: "text",
      compact: true,
      defaultValue: String(spec.defaultValue ?? ""),
      "data-knob-name": spec.name,
      "data-knob-kind": "string"
    }));
}

export function buildReferenceContent({ record, importSnippet, cssAssetInfo, jsAssetInfo, relatedExamples, compiledClasses }) {
  const name = record.component;
  const totalGzip = (cssAssetInfo?.gzipBytes ?? 0) + (jsAssetInfo?.gzipBytes ?? 0);
  const variants = renderVariantShowcase(name, record, "../");
  const knobs = buildKnobSpecs(record, compiledClasses);
  const usedIds = new Set();
  const variantByName = new Map((record.variants ?? []).map((v) => [v.name, v]));
  const uiCategory = classifyComponent(name);

  const toc = [
    { id: "interactive-stage", label: "Interactive stage", level: 2 },
    { id: "prop-knobs", label: "Prop knobs", level: 3 },
    { id: "import-and-usage", label: "Import & CSS", level: 2 },
    { id: "props", label: "Props", level: 2 },
    { id: "accessibility", label: "Accessibility", level: 2 }
  ];
  if (relatedExamples.length > 0) {
    toc.push({ id: "examples", label: "Related recipes", level: 2 });
  }

  const propRows = [
    [
      h("code", null, "...attrs"),
      h("code", null, record.inheritedAttributes),
      h("code", null, "-"),
      `Forwards all native <${record.element}> HTML and ARIA attributes (strips style and dangerouslySetInnerHTML).`
    ],
    ...(record.props ?? []).map((prop) => {
      const cleanName = prop.name.replace(/^"|"$/g, "");
      const variant = variantByName.get(cleanName);
      return [
        h("code", null, cleanName + (prop.required ? "*" : "")),
        h("code", null, prop.type),
        h("code", null, derivePropDefault(prop, variant)),
        describeProp(prop, variant)
      ];
    })
  ];

  const children = [
    h("div", { className: "docs-ref-meta" },
      h(Badge, { tone: "neutral" }, uiCategory),
      h("span", { className: "docs-size-pill" }, `<${record.element}>`),
      h("span", { className: "docs-size-pill" }, `${formatFootprint(totalGzip)} gzip (CSS+JS)`),
      cssAssetInfo && h("span", { className: "docs-size-pill" }, `CSS: ${cssAssetInfo.bytes} B raw`),
      h("span", { className: "docs-size-pill" }, "0 B runtime style")
    ),

    h(Heading, { level: 2, id: "interactive-stage" }, "Interactive stage"),
    h("section", {
      className: "docs-ref-stage-card",
      "aria-label": `${name} interactive preview`
    },
    h("div", { className: "docs-ref-stage-bar" },
      h("span", { className: "docs-pane-title" }, `${name} live canvas -- root class .${record.styles.rootClass}`),
      h("button", {
        type: "button",
        id: "ref-surface-toggle",
        className: "docs-action-btn",
        "aria-pressed": "false"
      }, "Light stage")
    ),
    h("div", {
      id: "ref-stage-surface",
      className: "docs-ref-stage-surface",
      "data-theme": "dark"
    },
    h("div", {
      id: "ref-live-target",
      className: "docs-ref-live-wrap",
      "data-component": name,
      "data-root-class": record.styles.rootClass,
      "data-element": record.element
    }, renderComponentPreview(name, { prefix: "../", keyPrefix: "live", interactive: true })),
    variants.length > 0 && h("div", { className: "docs-variant-strip" },
      h("p", { className: "docs-variant-label" }, "All compiled static variants side-by-side"),
      h("div", { className: "docs-variant-row" },
        ...variants.map((item) =>
          h("div", { key: item.label, className: "docs-variant-cell" },
            h("div", { className: "docs-variant-specimen", "aria-hidden": "true", inert: true }, item.node),
            h("span", { className: "docs-variant-tag" }, item.label)))))),
    h("div", {
      id: "ref-knobs",
      className: "docs-knobs-bar",
      "data-knobs": JSON.stringify({
        component: name,
        rootClass: record.styles.rootClass,
        knobs
      })
    },
    h(Heading, { level: 3, id: "prop-knobs", size: "sm" }, "Interactive prop knobs & state inspector"),
    knobs.length > 0
      ? h("div", { className: "docs-knobs-grid" }, ...knobs.map((spec) => renderKnobControl(spec, usedIds)))
      : h(Paragraph, { muted: true }, `Pure semantic <${record.element}> primitive with zero variant modifiers.`),
    h("div", {
      className: "docs-state-readout",
      id: "ref-state-readout",
      tabIndex: 0,
      role: "region",
      "aria-label": "Live component JSX readout"
    },
    `<${name} />  // class="${record.styles.rootClass}"`))),

    h(Heading, { level: 2, id: "import-and-usage" }, "Import & granular CSS"),
    h("div", { className: "docs-code-card" },
      h("div", { className: "docs-code-head" },
        h("span", { className: "docs-pane-title" }, `${record.import} -- ordered static CSS`),
        h("div", { className: "docs-action-group" },
          h("span", { id: "ref-copy-status", className: "docs-sr-only", role: "status", "aria-live": "polite" }),
          h("button", {
            type: "button",
            id: "ref-copy-import",
            className: "docs-action-btn",
            "data-copy-text": importSnippet
          }, "Copy imports"))
      ),
      h(CodeBlock, null, h("code", null, ...tokenizeImportSnippet(importSnippet)))),

    h(Heading, { level: 2, id: "props" }, "Props"),
    h("div", { className: "docs-table-scroll", tabIndex: 0, role: "region", "aria-label": `${name} props` },
      h(Table, { className: "docs-props-table" },
        h("caption", { className: "benchmark-caption" }, `TypeScript props extracted directly from packages/ui/src for ${name}.`),
        h(TableHead, null, h(TableRow, null,
          h(HeaderCell, { scope: "col" }, "Prop"),
          h(HeaderCell, { scope: "col" }, "Type"),
          h(HeaderCell, { scope: "col" }, "Default"),
          h(HeaderCell, { scope: "col" }, "Description"))),
        h(TableBody, null, ...propRows.map((cells, idx) =>
          h(TableRow, { key: idx },
            h(HeaderCell, { scope: "row" }, cells[0]),
            h(TableCell, null, cells[1]),
            h(TableCell, null, cells[2]),
            h(TableCell, null, cells[3])))))),

    h(Heading, { level: 2, id: "accessibility" }, "Accessibility"),
    h(Paragraph, null, record.accessibility.nativeSemantics),
    record.accessibility.keyboardInteractions?.length > 0 && h(List, null,
      ...record.accessibility.keyboardInteractions.map((k, idx) => h(ListItem, { key: idx }, k))),

    relatedExamples.length > 0 && h(Heading, { level: 2, id: "examples" }, "Related recipes"),
    relatedExamples.length > 0 && h(List, null,
      ...relatedExamples.map(({ id, title }) => h(ListItem, { key: id }, link(`../cookbook/${id}/`, title)))),

    h(Paragraph, null,
      link(`components/${name}.md`, "Raw Markdown reference"),
      " / ",
      link("../ui/", "Back to UI Directory"))
  ];

  return {
    title: name,
    eyebrow: `@susanbdev/ui -- ${uiCategory}`,
    lead: describeComponent(name, record.element),
    toc,
    children
  };
}

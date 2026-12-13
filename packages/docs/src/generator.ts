import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { sha256Hex } from "../../contracts/src/openapi.ts";
import type {
  AccessibilityRecord,
  AgentComponentRecord,
  ManifestDoc,
  PropRecord,
  TokenManifestDoc,
  VariantRecord
} from "../../styled-compiler/src/manifests.ts";

export interface GeneratedDocsSummary {
  readonly schemaVersion: 1;
  readonly sourceDigest: string;
  readonly componentCount: number;
  readonly tokenCount: number;
  readonly lifecycleHookCount: number;
  readonly contractOperationCount: number;
  readonly exampleCount: number;
  readonly generatedFiles: readonly string[];
}

const MODULE_TO_CATEGORY: Readonly<
  Record<string, AgentComponentRecord["category"]>
> = {
  grid: "layout",
  layout: "layout",
  typography: "typography",
  controls: "actions",
  forms: "forms",
  selection: "selection",
  filter: "selection",
  table: "data",
  data: "data",
  status: "feedback",
  overlay: "overlays",
  canvas: "canvas"
};

const VOID_ELEMENTS = new Set(["input", "img", "hr", "br", "col"]);

const ELEMENT_REF_TYPES: Readonly<Record<string, string>> = {
  a: "HTMLAnchorElement",
  article: "HTMLElement",
  aside: "HTMLElement",
  blockquote: "HTMLQuoteElement",
  button: "HTMLButtonElement",
  canvas: "HTMLCanvasElement",
  code: "HTMLElement",
  dd: "HTMLElement",
  details: "HTMLDetailsElement",
  dialog: "HTMLDialogElement",
  div: "HTMLDivElement",
  dl: "HTMLDListElement",
  dt: "HTMLElement",
  fieldset: "HTMLFieldSetElement",
  figcaption: "HTMLElement",
  figure: "HTMLElement",
  footer: "HTMLElement",
  form: "HTMLFormElement",
  h2: "HTMLHeadingElement",
  header: "HTMLElement",
  hr: "HTMLHRElement",
  img: "HTMLImageElement",
  input: "HTMLInputElement",
  kbd: "HTMLElement",
  label: "HTMLLabelElement",
  legend: "HTMLLegendElement",
  li: "HTMLLIElement",
  main: "HTMLElement",
  nav: "HTMLElement",
  ol: "HTMLOListElement",
  output: "HTMLOutputElement",
  p: "HTMLParagraphElement",
  pre: "HTMLPreElement",
  progress: "HTMLProgressElement",
  section: "HTMLElement",
  select: "HTMLSelectElement",
  span: "HTMLSpanElement",
  summary: "HTMLElement",
  table: "HTMLTableElement",
  tbody: "HTMLTableSectionElement",
  td: "HTMLTableCellElement",
  textarea: "HTMLTextAreaElement",
  th: "HTMLTableCellElement",
  thead: "HTMLTableSectionElement",
  time: "HTMLTimeElement",
  tr: "HTMLTableRowElement",
  ul: "HTMLUListElement"
};

function inferAccessibility(
  name: string,
  element: string,
  moduleName: string
): AccessibilityRecord {
  if (name === "Dialog" || name === "Inspector") {
    return {
      role: "dialog",
      nativeSemantics:
        "Native <dialog> rendered in browser top-layer via showModal()/close() with backdrop inertia.",
      requiredAttributes: ["aria-labelledby or aria-label"],
      keyboardInteractions: ["Escape closes modal unless cancel is prevented", "Tab cycles within modal"],
      relationships: ["aria-labelledby -> Heading id", "Restores focus to origin trigger on close"]
    };
  }
  if (name === "Popover") {
    return {
      nativeSemantics:
        "Native Popover API host (popover='auto' | 'manual') promoted to browser top-layer.",
      keyboardInteractions: ["Escape light-dismisses when mode='auto'"],
      relationships: ["popovertarget on trigger Button"]
    };
  }
  if (name === "Tooltip") {
    return {
      role: "tooltip",
      nativeSemantics: "Supplemental description span with role='tooltip'.",
      relationships: ["Referenced via aria-describedby from trigger control"]
    };
  }
  if (name === "Combobox" || name === "Autocomplete" || name === "Typeahead") {
    return {
      role: "combobox",
      nativeSemantics:
        "ARIA 1.2 combobox <input> paired with external <Listbox> and <Option> primitives.",
      requiredAttributes: ["aria-expanded", "aria-controls (when expanded)", "Label via htmlFor or aria-label"],
      keyboardInteractions: [
        "ArrowDown / ArrowUp navigates active option",
        "Enter commits active option",
        "Escape collapses popup",
        "Home / End jumps to first or last option"
      ],
      relationships: ["aria-controls -> Listbox id", "aria-activedescendant -> active Option id"]
    };
  }
  if (name === "Listbox") {
    return {
      role: "listbox",
      nativeSemantics: "Semantic <ul role='listbox'> container for <Option> items.",
      requiredAttributes: ["id", "aria-label or aria-labelledby"],
      keyboardInteractions: ["Managed by associated Combobox or roving focus"]
    };
  }
  if (name === "Option") {
    return {
      role: "option",
      nativeSemantics: "Semantic <li role='option'> item reflecting aria-selected and aria-disabled.",
      requiredAttributes: ["id", "selected (maps to aria-selected)"]
    };
  }
  if (name === "ErrorSummary") {
    return {
      role: "alert",
      nativeSemantics: "Focusable validation summary region (<div role='alert' tabIndex={-1}>).",
      relationships: ["Anchor links (#field-id) jump focus directly to invalid form controls"]
    };
  }
  if (name === "Alert" || name === "ErrorPanel") {
    return {
      role: "alert",
      nativeSemantics: "Live status/alert container announcing critical or polite feedback.",
      keyboardInteractions: ["Optional recovery action Button receives standard Tab/Enter/Space"]
    };
  }
  if (name === "Progress" || name === "PendingSurface" || name === "Skeleton") {
    return {
      role: element === "progress" ? "progressbar" : "status",
      nativeSemantics:
        element === "progress"
          ? "Native <progress> element with determinate value/max or indeterminate state."
          : "In-place spatial loading surface preserving layout geometry with aria-busy.",
      relationships: ["aria-busy='true' while pending"]
    };
  }
  if (element === "button") {
    return {
      role: "button",
      nativeSemantics: "Native <button> (defaults type='button' inside controls to prevent accidental submit).",
      keyboardInteractions: ["Enter and Space activate button"],
      relationships: ["aria-busy='true' when loading", "aria-pressed for toggle states"]
    };
  }
  if (element === "input" || element === "textarea" || element === "select") {
    return {
      nativeSemantics: `Native <${element}> form control participating in standard form submission and constraint validation.`,
      requiredAttributes: ["Associated <Label htmlFor> or aria-label"],
      keyboardInteractions: ["Standard browser form control keyboard navigation"],
      relationships: ["aria-describedby -> FieldHint / FieldError id", "aria-invalid when invalid"]
    };
  }
  if (moduleName === "table") {
    return {
      nativeSemantics: `Native HTML table primitive (<${element}>) preserving screen-reader row/column navigation.`,
      relationships: ["HeaderCell uses scope='col' and aria-sort when sorted"]
    };
  }
  return {
    nativeSemantics: `Honest single semantic <${element}> element with zero wrapper nodes.`
  };
}

const STANDARD_EVENTS_BY_ELEMENT: Readonly<Record<string, readonly string[]>> = {
  button: ["onClick", "onFocus", "onBlur", "onKeyDown"],
  input: ["onChange", "onInput", "onFocus", "onBlur", "onKeyDown"],
  textarea: ["onChange", "onInput", "onFocus", "onBlur"],
  select: ["onChange", "onFocus", "onBlur"],
  form: ["onSubmit", "onReset"],
  dialog: ["onClose", "onCancel"],
  details: ["onToggle"],
  a: ["onClick", "onFocus", "onBlur"]
};

const SKIP_HTML_BASE_PROPS = new Set([
  "children",
  "className",
  "id",
  "title",
  "tabIndex",
  "role",
  "hidden",
  "dir",
  "lang",
  "slot",
  "key",
  "ref",
  "style",
  "dangerouslySetInnerHTML"
]);

function extractAstPropsMap(repoRoot: string): Map<string, PropRecord[]> {
  const uiSrcDir = path.join(repoRoot, "packages", "ui", "src");
  const entryFiles = fs
    .readdirSync(uiSrcDir)
    .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
    .map((f) => path.join(uiSrcDir, f));

  const program = ts.createProgram(entryFiles, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true
  });
  const checker = program.getTypeChecker();
  const result = new Map<string, PropRecord[]>();

  for (const sf of program.getSourceFiles()) {
    if (!sf.fileName.startsWith(uiSrcDir)) continue;

    // Collect explicit *Props and *Style interfaces in this file
    const declByName = new Map<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>();
    ts.forEachChild(sf, (node) => {
      if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
        declByName.set(node.name.text, node);
      }
    });

    for (const [declName, declNode] of declByName) {
      const compMatch = /^([A-Z][A-Za-z0-9_]*?)(Props|Style)$/.exec(declName);
      if (!compMatch) continue;
      const compName = compMatch[1]!;
      const suffix = compMatch[2]!;
      if (suffix === "Style" && result.has(compName)) continue;

      const props: PropRecord[] = [];
      if (ts.isInterfaceDeclaration(declNode)) {
        for (const member of declNode.members) {
          if (!ts.isPropertySignature(member) || !member.name) continue;
          const propName = member.name.getText(sf);
          if (SKIP_HTML_BASE_PROPS.has(propName) || propName.startsWith("aria-") || propName.startsWith("on")) {
            continue;
          }
          const sym = checker.getSymbolAtLocation(member.name);
          const propType = member.type
            ? member.type.getText(sf).replace(/\s+/g, " ")
            : sym
              ? checker.typeToString(checker.getTypeOfSymbolAtLocation(sym, member))
              : "unknown";
          const doc = sym
            ? ts.displayPartsToString(sym.getDocumentationComment(checker)).trim()
            : "";
          props.push({
            name: propName,
            type: propType,
            required: !member.questionToken,
            ...(doc ? { description: doc } : {})
          });
        }
      }
      result.set(compName, props);
    }
  }

  return result;
}

function buildVariantsForEntry(
  entry: ManifestDoc["components"][number]
): VariantRecord[] {
  return entry.styleProps.map((sp) => {
    const isBool =
      sp.values.length === 2 &&
      sp.values.includes("true") &&
      sp.values.includes("false");
    const modifierClasses = isBool
      ? [`${entry.namespace}--${toKebab(sp.name)}`]
      : sp.values
          .filter((v) => !v.includes("..") && !v.includes("<"))
          .map((v) => `${entry.namespace}--${toKebab(v)}`);
    return {
      name: sp.name,
      kind: isBool ? "boolean" : "enum",
      values: sp.values,
      modifierClasses
    };
  });
}

function toKebab(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function renderComponentMarkdown(record: AgentComponentRecord): string {
  const lines: string[] = [
    `# ${record.component}`,
    "",
    `- **Category**: \`${record.category}\``,
    `- **Native HTML Element**: \`<${record.element}>\``,
    `- **Root CSS Selector**: \`.${record.styles.rootClass}\``,
    `- **Granular JS Import**: \`import { ${record.component} } from "${record.import}"\``,
    `- **Granular CSS Asset**: \`${record.styles.cssAsset}\``,
    `- **SCSS Partial**: \`@susanbdev/ui/${record.styles.scssPartial}\``,
    `- **SSR Compatible**: \`${String(record.ssrCompatible)}\` | **State Ownership**: \`${record.stateOwnership}\` | **Network Access**: \`false\``,
    "",
    "## Props",
    ""
  ];

  if (record.props.length === 0) {
    lines.push(
      `Inherits all standard \`${record.inheritedAttributes}\` attributes (\`style\` and \`dangerouslySetInnerHTML\` are stripped for CSP compliance).`,
      ""
    );
  } else {
    lines.push("| Prop | Type | Required |", "| :--- | :--- | :--- |");
    for (const p of record.props) {
      lines.push(
        `| \`${p.name}\` | \`${p.type.replace(/\\/g, "\\\\").replace(/\|/g, "\\|")}\` | \`${String(p.required)}\` |`
      );
    }
    lines.push(
      "",
      `Also forwards native \`${record.inheritedAttributes}\` attributes with \`ref: Ref<${record.refType}>\`.`,
      ""
    );
  }

  if (record.variants.length > 0) {
    lines.push("## Static Style Variants", "");
    for (const v of record.variants) {
      lines.push(
        `- \`${v.name}\` (${v.kind}: \`${v.values.join(", ")}\`) -> \`${v.modifierClasses.join(", ") || "dynamic token class"}\``
      );
    }
    lines.push("");
  }

  lines.push(
    "## Accessibility",
    "",
    `- **Semantics**: ${record.accessibility.nativeSemantics}`
  );
  if (record.accessibility.role) {
    lines.push(`- **ARIA Role**: \`${record.accessibility.role}\``);
  }
  if (record.accessibility.requiredAttributes?.length) {
    lines.push(
      `- **Required Attributes**: ${record.accessibility.requiredAttributes.map((a) => `\`${a}\``).join(", ")}`
    );
  }
  if (record.accessibility.keyboardInteractions?.length) {
    lines.push(
      `- **Keyboard**: ${record.accessibility.keyboardInteractions.join("; ")}`
    );
  }
  if (record.accessibility.relationships?.length) {
    lines.push(
      `- **Relationships**: ${record.accessibility.relationships.join("; ")}`
    );
  }
  lines.push("");

  return lines.join("\n");
}

function collectSourceFiles(dir: string, exts: readonly string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full, exts));
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function computeSourceInputsDigest(repoRoot: string): string {
  const roots = [
    path.join(repoRoot, "packages", "ui", "src"),
    path.join(repoRoot, "packages", "styled", "src"),
    path.join(repoRoot, "packages", "lifecycle", "src"),
    path.join(repoRoot, "packages", "data", "src"),
    path.join(repoRoot, "packages", "contracts", "src"),
    path.join(repoRoot, "packages", "state", "src"),
    path.join(repoRoot, "packages", "docs", "src")
  ];
  const exts = [".ts", ".tsx", ".mjs", ".js"];
  const chunks: string[] = [];
  for (const dir of roots) {
    for (const abs of collectSourceFiles(dir, exts)) {
      const rel = path.relative(repoRoot, abs).replace(/\\/g, "/");
      chunks.push(`${rel}:${sha256Hex(fs.readFileSync(abs, "utf8"))}`);
    }
  }
  for (const rel of ["dist/styles.css", "dist/asset-manifest.json", "dist/manifest.json"]) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs)) {
      chunks.push(`${rel}:${sha256Hex(fs.readFileSync(abs, "utf8"))}`);
    }
  }
  return `sha256:${sha256Hex(chunks.join("\n"))}`;
}

export function generateAllDocumentation(
  repoRoot: string,
  exampleNames: readonly string[],
  options: { readonly checkOnly?: boolean } = {}
): GeneratedDocsSummary {
  const checkOnly = Boolean(options.checkOnly);
  const rootDist = path.join(repoRoot, "dist");
  const uiDist = path.join(repoRoot, "packages", "ui", "dist");
  const docsDist = path.join(repoRoot, "packages", "docs", "dist");

  const manifestPath = path.join(rootDist, "manifest.json");
  const tokenManifestPath = path.join(rootDist, "tokens-manifest.json");
  const lcManifestPath = path.join(repoRoot, "packages", "lifecycle", "dist", "manifest.json");
  const ctManifestPath = path.join(repoRoot, "packages", "contracts", "dist", "manifest.json");
  const dtManifestPath = path.join(repoRoot, "packages", "data", "dist", "manifest.json");

  if (!fs.existsSync(manifestPath) || !fs.existsSync(tokenManifestPath)) {
    throw new Error("dist/manifest.json missing -- run npm run build before docs generation");
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ManifestDoc;
  const tokenManifest = JSON.parse(
    fs.readFileSync(tokenManifestPath, "utf8")
  ) as TokenManifestDoc;
  const lcManifest = JSON.parse(fs.readFileSync(lcManifestPath, "utf8")) as {
    hooks: ReadonlyArray<{
      name: string;
      subpath: string;
      events: readonly string[];
      source: string;
      ssrBehavior: string;
    }>;
  };
  const ctManifest = JSON.parse(fs.readFileSync(ctManifestPath, "utf8")) as {
    referenceContract: {
      title: string;
      openApi30Digest: string;
      openApi31Digest: string;
      operations: ReadonlyArray<{
        method: string;
        operationId: string;
        summary: string;
      }>;
    };
  };
  const dtManifest = JSON.parse(fs.readFileSync(dtManifestPath, "utf8")) as {
    subpaths: readonly string[];
    capabilities: readonly string[];
  };

  const astPropsByComp = extractAstPropsMap(repoRoot);

  const docsManifestsDir = path.join(docsDist, "manifests");
  const docsRefDir = path.join(docsDist, "reference");
  const docsCompRefDir = path.join(docsRefDir, "components");
  const emitOrVerify = (targetPath: string, expected: string): void => {
    if (checkOnly) {
      if (!fs.existsSync(targetPath)) {
        throw new Error(`Missing generated documentation file: ${path.relative(repoRoot, targetPath)}`);
      }
      const actual = fs.readFileSync(targetPath, "utf8");
      if (actual !== expected) {
        throw new Error(`Documentation drift detected in ${path.relative(repoRoot, targetPath)} -- run npm run docs:build`);
      }
      return;
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, expected, "utf8");
  };

  if (!checkOnly) {
    fs.mkdirSync(docsManifestsDir, { recursive: true });
    fs.mkdirSync(docsCompRefDir, { recursive: true });
  }

  const generatedFiles: string[] = [];
  const records: AgentComponentRecord[] = [];

  for (const entry of manifest.components) {
    const element = entry.tag.replace(/^<|>$/g, "");
    const category = MODULE_TO_CATEGORY[entry.module] ?? "layout";
    const variants = buildVariantsForEntry(entry);
    const extractedProps = astPropsByComp.get(entry.name) ?? [];
    const fallbackProps: PropRecord[] =
      extractedProps.length > 0
        ? extractedProps
        : entry.styleProps.map((sp) => ({
            name: sp.name,
            type: sp.values.join(" | "),
            required: false
          }));

    const isCanvas = element === "canvas";
    const isVoid = VOID_ELEMENTS.has(element);
    const hasBrowserSync =
      entry.name === "Dialog" ||
      entry.name === "Inspector" ||
      entry.name === "Popover" ||
      isCanvas;

    const record: AgentComponentRecord = {
      schemaVersion: 1,
      component: entry.name,
      category,
      element,
      namespace: entry.namespace,
      import: entry.importPath,
      namedImport: "@susanbdev/ui",
      sourceModule: `packages/ui/src/${entry.module}.${entry.module === "a11y" || entry.module === "transitions" ? "ts" : "tsx"}`,
      composition: isCanvas ? "canvas" : isVoid ? "void" : "children",
      stateOwnership: hasBrowserSync ? "browser-native" : "external",
      networkAccess: false,
      ssrCompatible: true,
      browserOnly: false,
      inheritedAttributes: `ComponentPropsWithRef<"${element}">`,
      refType: ELEMENT_REF_TYPES[element] ?? "HTMLElement",
      events: STANDARD_EVENTS_BY_ELEMENT[element] ?? ["onClick"],
      props: fallbackProps,
      variants,
      accessibility: inferAccessibility(entry.name, element, entry.module),
      styles: {
        scope: "module",
        runtimeGeneration: false,
        rootClass: entry.namespace,
        modifiers: variants.flatMap((v) => v.modifierClasses),
        fragments: entry.fragments,
        tokens: entry.componentTokens,
        globalTokens: entry.globalTokens,
        scssVars: entry.scssVars,
        cssAsset: entry.cssAsset,
        cssDependencies: entry.cssDependencies,
        scssPartial: `scss/components/_${entry.name}.scss`
      },
      dependencies: ["react"]
    };

    records.push(record);
    const serializedRecord = JSON.stringify(record, null, 2) + "\n";

    // Write or verify enriched per-component manifest across root dist, ui dist, and docs dist
    for (const targetDir of [
      path.join(rootDist, "manifests"),
      path.join(uiDist, "manifests"),
      docsManifestsDir
    ]) {
      emitOrVerify(path.join(targetDir, `${entry.name}.json`), serializedRecord);
    }

    const mdRel = `reference/components/${entry.name}.md`;
    emitOrVerify(path.join(docsDist, mdRel), renderComponentMarkdown(record));
    generatedFiles.push(mdRel);
  }

  // Generate Lifecycle Reference
  const lifecycleMd = [
    "# `@susanbdev/lifecycle` -- Opt-In Lifecycle Observation",
    "",
    "Strictly opt-in React hooks and framework-neutral observers for browser paint, React commit, native motion, and async operation lifecycles.",
    "",
    "- **Core UI Coupling**: `false` (zero automatic installation inside `@susanbdev/ui`)",
    "- **Telemetry / Network**: `false` (strictly local callbacks; zero background beacons)",
    "- **Bundle Overhead When Unimported**: `0 B`",
    "",
    "## Hooks & Event Ordering",
    "",
    ...lcManifest.hooks.flatMap((h) => [
      `### \`${h.name}\` (\`${h.subpath}\`)`,
      `- **Events**: ${h.events.map((e) => `\`${e}\``).join(" -> ")}`,
      `- **Observation Source**: \`${h.source}\``,
      `- **SSR & Reduced-Motion Behavior**: ${h.ssrBehavior}`,
      ""
    ])
  ].join("\n");
  emitOrVerify(path.join(docsRefDir, "lifecycle.md"), lifecycleMd);
  generatedFiles.push("reference/lifecycle.md");

  // Generate Data & Contracts Reference
  const dataMd = [
    "# `@susanbdev/data` -- Native Fetch & TanStack Query Integration",
    "",
    "Optional protocol-safe data acquisition, pagination, optimistic updates, and SSR hydration.",
    "",
    "## Subpaths",
    ...dtManifest.subpaths.map((s) => `- \`${s}\``),
    "",
    "## Capabilities",
    ...dtManifest.capabilities.map((c) => `- ${c}`),
    ""
  ].join("\n");
  emitOrVerify(path.join(docsRefDir, "data.md"), dataMd);
  generatedFiles.push("reference/data.md");

  const contractsMd = [
    "# `@susanbdev/contracts` -- Code-First OpenAPI 3.0/3.1 & Runtime Validation",
    "",
    `- **Reference Contract**: ${ctManifest.referenceContract.title}`,
    `- **OpenAPI 3.0.3 Digest**: \`${ctManifest.referenceContract.openApi30Digest}\``,
    `- **OpenAPI 3.1.0 Digest**: \`${ctManifest.referenceContract.openApi31Digest}\``,
    "",
    "## Verified Reference Operations",
    ...ctManifest.referenceContract.operations.map(
      (op) => `- \`${op.method}\` (\`${op.operationId}\`): ${op.summary}`
    ),
    ""
  ].join("\n");
  emitOrVerify(path.join(docsRefDir, "contracts.md"), contractsMd);
  generatedFiles.push("reference/contracts.md");

  // Generate Tokens Reference
  const tokensMd = [
    "# `@susanbdev/styled` -- Semantic Token & Theme Architecture",
    "",
    `- **Total Canonical Tokens**: \`${tokenManifest.tokenCount}\``,
    `- **Domains (${tokenManifest.domains.length})**: ${tokenManifest.domains.map((d) => `\`${d}\``).join(", ")}`,
    "",
    "## Curated Showcase Themes",
    ...tokenManifest.themes.map(
      (th) =>
        `- **\`${th.id}\`** (${th.label}, scheme: \`${th.colorScheme}\`, overrides: \`${th.overrideCount}\`)`
    ),
    ""
  ].join("\n");
  emitOrVerify(path.join(docsRefDir, "tokens.md"), tokensMd);
  generatedFiles.push("reference/tokens.md");

  // Complete Index
  const indexMd = [
    "# VUI V1 Complete Documentation Index",
    "",
    "Beautiful interfaces. Boring implementation. Built for agents. Designed for humans. Compiled for the browser.",
    "",
    "## Workspace Packages",
    `- \`@susanbdev/ui\`: ${records.length} stateless \`1-In -> 1-Out\` semantic HTML primitives (\`0 B\` runtime style engine)`,
    "- `@susanbdev/styled`: TypeScript-authored static CSS/SCSS & semantic token schema",
    "- `@susanbdev/styled-compiler`: AST style extractor, SCSS/CSS emitter, Vite/esbuild plugins, WOFF2 pipeline",
    "- `@susanbdev/lifecycle`: Opt-in `usePaint`, `useRender`, `useMotion`, `useOperation` hooks",
    "- `@susanbdev/data`: Native `fetch` + `@tanstack/react-query` client, pagination, optimistic rollback, SSR",
    "- `@susanbdev/contracts`: Code-first OpenAPI 3.0/3.1 emitter, TS bindings, and `ajv` boundary validator",
    "",
    "## Executable Typed Examples",
    ...exampleNames.map((ex) => `- \`${ex}\` (\`packages/docs/src/examples.tsx\`)`),
    "",
    `## Component Reference (\`${records.length}\` Primitives)`,
    ...records.map(
      (r) =>
        `- [${r.component}](./components/${r.component}.md) -- \`<${r.element}>\` (\`.${r.styles.rootClass}\`, category: \`${r.category}\`)`
    ),
    ""
  ].join("\n");
  emitOrVerify(path.join(docsRefDir, "INDEX.md"), indexMd);
  generatedFiles.push("reference/INDEX.md");

  const summary: GeneratedDocsSummary = {
    schemaVersion: 1,
    sourceDigest: computeSourceInputsDigest(repoRoot),
    componentCount: records.length,
    tokenCount: tokenManifest.tokenCount,
    lifecycleHookCount: lcManifest.hooks.length,
    contractOperationCount: ctManifest.referenceContract.operations.length,
    exampleCount: exampleNames.length,
    generatedFiles
  };

  emitOrVerify(
    path.join(docsDist, "docs-manifest.json"),
    JSON.stringify(summary, null, 2) + "\n"
  );

  return summary;
}

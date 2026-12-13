import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import type { ComponentManifestEntry, ManifestDoc } from "./manifests.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(THIS_DIR, path.basename(THIS_DIR) === "dist" ? ".." : "../../..");

export const FOUNDATION_ORDER = [
  "reset",
  "tokens",
  "typography",
  "grid",
  "motion",
  "utilities"
] as const;

export type FoundationId = (typeof FOUNDATION_ORDER)[number];

export const GRID_COMPONENTS = ["Container", "Row", "Col"] as const;

export const VIRTUAL_LAYERS_CSS_ID = "virtual:vui-layers.css";

const FOUNDATION_SET = new Set<string>(FOUNDATION_ORDER);

let cachedManifestPath = "";
let cachedManifestMtime = -1;
let cachedManifestDoc: ManifestDoc | null = null;

export function loadStyleManifest(repoRoot = DEFAULT_REPO_ROOT): ManifestDoc {
  const candidates = [
    path.join(repoRoot, "dist", "manifest.json"),
    path.join(repoRoot, "packages", "ui", "dist", "manifest.json")
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(
      "Missing @susanbdev/ui dist/manifest.json -- run `npm run build` before invoking stylesheet retention."
    );
  }
  const stat = fs.statSync(found);
  if (
    cachedManifestDoc &&
    cachedManifestPath === found &&
    cachedManifestMtime === stat.mtimeMs
  ) {
    return cachedManifestDoc;
  }
  const parsed = JSON.parse(fs.readFileSync(found, "utf8")) as ManifestDoc;
  cachedManifestPath = found;
  cachedManifestMtime = stat.mtimeMs;
  cachedManifestDoc = parsed;
  return parsed;
}

export function isInternalOrVendorModule(
  rawFilePath: string,
  repoRoot = DEFAULT_REPO_ROOT
): boolean {
  if (!rawFilePath || rawFilePath.startsWith("\0") || rawFilePath.startsWith("virtual:")) {
    return true;
  }
  const normalized = rawFilePath.replace(/\\/g, "/");
  if (normalized.includes("/node_modules/")) {
    return true;
  }
  const rootNorm = repoRoot.replace(/\\/g, "/").replace(/\/+$/, "");
  if (
    normalized.startsWith(`${rootNorm}/packages/ui/src/`) ||
    normalized.startsWith(`${rootNorm}/packages/ui/dist/`) ||
    normalized.startsWith(`${rootNorm}/dist/esm/`) ||
    normalized.startsWith(`${rootNorm}/packages/styled/src/`) ||
    normalized.startsWith(`${rootNorm}/packages/styled-compiler/src/`)
  ) {
    return true;
  }
  return false;
}

export interface ResolveStylesheetsOptions {
  readonly foundations?: readonly FoundationId[];
  readonly manifest?: ManifestDoc;
  readonly repoRoot?: string;
}

export function resolveComponentStylesheets(
  componentNames: readonly string[],
  options: ResolveStylesheetsOptions = {}
): readonly string[] {
  const manifest = options.manifest ?? loadStyleManifest(options.repoRoot);
  const byName = new Map<string, ComponentManifestEntry>(
    manifest.components.map((c) => [c.name, c])
  );
  const foundationMap = new Map<string, string>(
    manifest.foundations.map((f) => [f.id, f.cssAsset])
  );

  const selectedFoundations = new Set<string>(options.foundations ?? []);
  for (const id of selectedFoundations) {
    if (!FOUNDATION_SET.has(id)) {
      throw new Error(
        `Unknown VUI foundation "${id}". Valid foundations: ${FOUNDATION_ORDER.join(", ")}`
      );
    }
  }

  const ordered: string[] = [];
  const pushUnique = (asset: string): void => {
    if (!ordered.includes(asset)) {
      ordered.push(asset);
    }
  };

  // 1. Foundations in canonical @layer priority order
  for (const fid of FOUNDATION_ORDER) {
    if (selectedFoundations.has(fid)) {
      const asset = foundationMap.get(fid) ?? `@susanbdev/ui/css/${fid}.css`;
      pushUnique(asset);
    }
  }

  // 2. Transitive component stylesheets in base-before-derived topological order
  for (const compName of componentNames) {
    const entry = byName.get(compName);
    if (!entry) continue;
    const deps =
      entry.cssDependencies && entry.cssDependencies.length > 0
        ? entry.cssDependencies
        : [entry.cssAsset];
    for (const cssAsset of deps) {
      pushUnique(cssAsset);
    }
  }

  return ordered;
}

export interface RetainedModuleStyles {
  readonly usedComponents: readonly string[];
  readonly cssAssets: readonly string[];
  readonly injectableCssImports: readonly string[];
  readonly hasAggregateStylesImport: boolean;
}

function inferScriptKind(fileName: string): ts.ScriptKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function isNonPackageStyleSpecifier(specifier: string): boolean {
  return (
    specifier === "@susanbdev/ui/styles.css" ||
    specifier.startsWith("@susanbdev/ui/css/") ||
    specifier === "@susanbdev/ui/scss" ||
    specifier.startsWith("@susanbdev/ui/scss/") ||
    specifier.startsWith("@susanbdev/ui/fonts/") ||
    specifier.startsWith("@susanbdev/ui/manifests/") ||
    specifier.endsWith(".json") ||
    specifier.endsWith(".md")
  );
}

function normalizeCssSpecifier(spec: string): string {
  if (spec.startsWith("@susanbdev/ui/css/") && !spec.endsWith(".css")) {
    return `${spec}.css`;
  }
  return spec;
}

export function extractRetainedStylesheets(
  sourceCode: string,
  fileName: string,
  options: ResolveStylesheetsOptions = {}
): RetainedModuleStyles {
  // Quick check: if source neither references @susanbdev/ui nor requests foundations, return empty fast
  const hasFoundations = (options.foundations?.length ?? 0) > 0;
  if (!sourceCode.includes("@susanbdev/ui") && !hasFoundations) {
    return {
      usedComponents: [],
      cssAssets: [],
      injectableCssImports: [],
      hasAggregateStylesImport: false
    };
  }

  const manifest = options.manifest ?? loadStyleManifest(options.repoRoot);
  const byName = new Map<string, ComponentManifestEntry>(
    manifest.components.map((c) => [c.name, c])
  );

  const sf = ts.createSourceFile(
    fileName,
    sourceCode,
    ts.ScriptTarget.ESNext,
    true,
    inferScriptKind(fileName)
  );

  const existingCssImports = new Set<string>();
  let hasAggregateStylesImport = false;

  // Map from local identifier -> VUI component name (preserving declaration encounter order)
  const localBindingToComponent = new Map<string, string>();
  const namespaceBindings = new Set<string>();
  const directlyReexportedComponents: string[] = [];

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const modSpec = stmt.moduleSpecifier.text;
      if (modSpec === "@susanbdev/ui/styles.css") {
        hasAggregateStylesImport = true;
        existingCssImports.add(modSpec);
        continue;
      }
      if (modSpec.startsWith("@susanbdev/ui/css/")) {
        existingCssImports.add(normalizeCssSpecifier(modSpec));
        continue;
      }
      if (modSpec !== "@susanbdev/ui" && !modSpec.startsWith("@susanbdev/ui/")) {
        continue;
      }
      if (isNonPackageStyleSpecifier(modSpec)) {
        continue;
      }

      const clause = stmt.importClause;
      if (!clause || clause.isTypeOnly) {
        continue;
      }

      const subpath =
        modSpec === "@susanbdev/ui" ? null : modSpec.slice("@susanbdev/ui/".length);
      const subpathComponent =
        subpath && byName.has(subpath) ? subpath : null;

      if (clause.name && subpathComponent) {
        localBindingToComponent.set(clause.name.text, subpathComponent);
      }

      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          if (modSpec === "@susanbdev/ui") {
            namespaceBindings.add(clause.namedBindings.name.text);
          }
        } else if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            if (el.isTypeOnly) continue;
            const importedIdent = el.propertyName
              ? el.propertyName.text
              : el.name.text;
            const localIdent = el.name.text;
            if (importedIdent === "default" && subpathComponent) {
              localBindingToComponent.set(localIdent, subpathComponent);
            } else if (byName.has(importedIdent)) {
              localBindingToComponent.set(localIdent, importedIdent);
            }
          }
        }
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      !stmt.isTypeOnly &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const modSpec = stmt.moduleSpecifier.text;
      if (modSpec !== "@susanbdev/ui" && !modSpec.startsWith("@susanbdev/ui/")) {
        continue;
      }
      if (isNonPackageStyleSpecifier(modSpec)) {
        continue;
      }
      const subpath =
        modSpec === "@susanbdev/ui" ? null : modSpec.slice("@susanbdev/ui/".length);
      const subpathComponent =
        subpath && byName.has(subpath) ? subpath : null;

      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          if (el.isTypeOnly) continue;
          const exportedFrom = el.propertyName
            ? el.propertyName.text
            : el.name.text;
          if (exportedFrom === "default" && subpathComponent) {
            if (!directlyReexportedComponents.includes(subpathComponent)) {
              directlyReexportedComponents.push(subpathComponent);
            }
          } else if (byName.has(exportedFrom)) {
            if (!directlyReexportedComponents.includes(exportedFrom)) {
              directlyReexportedComponents.push(exportedFrom);
            }
          }
        }
      }
    }
  }

  const referencedLocalIdents = new Set<string>();
  const referencedNamespaceComponents = new Set<string>();

  const walkRuntimeAst = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isTypeNode(node)
    ) {
      return;
    }

    if (ts.isExportDeclaration(node) && node.isTypeOnly) {
      return;
    }
    if (ts.isExportSpecifier(node) && node.isTypeOnly) {
      return;
    }

    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      namespaceBindings.has(node.expression.text)
    ) {
      const memberName = node.name.text;
      if (byName.has(memberName)) {
        referencedNamespaceComponents.add(memberName);
      }
      return;
    }

    if (
      ts.isJsxOpeningElement(node) ||
      ts.isJsxSelfClosingElement(node)
    ) {
      const tagName = node.tagName;
      if (
        ts.isPropertyAccessExpression(tagName) &&
        ts.isIdentifier(tagName.expression) &&
        namespaceBindings.has(tagName.expression.text)
      ) {
        const memberName = tagName.name.text;
        if (byName.has(memberName)) {
          referencedNamespaceComponents.add(memberName);
        }
      }
    }

    if (ts.isIdentifier(node) && localBindingToComponent.has(node.text)) {
      const parent = node.parent;
      // Ignore property access `.Button` where `Button` is the right-hand member of another object
      if (
        parent &&
        ts.isPropertyAccessExpression(parent) &&
        parent.name === node
      ) {
        return;
      }
      // Ignore non-computed `{ Button: 123 }` object property key when not shorthand
      if (
        parent &&
        ts.isPropertyAssignment(parent) &&
        parent.name === node
      ) {
        return;
      }
      // Ignore export alias right-hand name in `export { Local as Alias }` (only `Local` is the binding!)
      if (
        parent &&
        ts.isExportSpecifier(parent) &&
        parent.propertyName &&
        parent.name === node
      ) {
        return;
      }
      referencedLocalIdents.add(node.text);
    }

    ts.forEachChild(node, (child) => {
      // Skip type annotations attached to value declarations (e.g., `const x: typeof Dialog = ...`)
      if (ts.isTypeNode(child)) return;
      walkRuntimeAst(child);
    });
  };

  for (const stmt of sf.statements) {
    walkRuntimeAst(stmt);
  }

  const usedComponents: string[] = [];
  const pushUsed = (compName: string): void => {
    if (!usedComponents.includes(compName)) {
      usedComponents.push(compName);
    }
  };

  for (const [localIdent, compName] of localBindingToComponent.entries()) {
    if (referencedLocalIdents.has(localIdent)) {
      pushUsed(compName);
    }
  }
  for (const compName of referencedNamespaceComponents) {
    pushUsed(compName);
  }
  for (const compName of directlyReexportedComponents) {
    pushUsed(compName);
  }

  const cssAssets = resolveComponentStylesheets(usedComponents, {
    foundations: options.foundations,
    manifest
  });

  const injectableCssImports = hasAggregateStylesImport
    ? []
    : cssAssets.filter((asset) => !existingCssImports.has(asset));

  return {
    usedComponents,
    cssAssets,
    injectableCssImports,
    hasAggregateStylesImport
  };
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export interface RenderSsrLinksOptions {
  readonly hrefPrefix?: string;
  readonly resolveHref?: (cssAsset: string) => string;
}

export function renderSsrStylesheetLinks(
  cssAssets: readonly string[],
  options: RenderSsrLinksOptions = {}
): string {
  const prefix = (options.hrefPrefix ?? "/assets/vui/css").replace(/\/+$/, "");
  const unique = Array.from(new Set(cssAssets));
  return unique
    .map((asset) => {
      const href = options.resolveHref
        ? options.resolveHref(asset)
        : asset.startsWith("@susanbdev/ui/css/")
          ? `${prefix}/${asset.slice("@susanbdev/ui/css/".length)}`
          : asset === "@susanbdev/ui/styles.css"
            ? `${prefix}/styles.css`
            : asset;
      return `<link rel="stylesheet" href="${escapeAttr(href)}" />`;
    })
    .join("\n");
}

import fs from "node:fs";
import path from "node:path";
import { compileTrie, matchRoute, type RouteRecord, type RouteTrie } from "./trie.ts";
import { normalizePathname, sanitizeRouteUrl, stripBasePath } from "./url.ts";

export interface SegmentFiles {
  readonly layout?: string;
  readonly template?: string;
  readonly loading?: string;
  readonly error?: string;
  readonly notFound?: string;
}

export interface RouteEntry {
  readonly id: string;
  readonly pattern: string;
  readonly pageFile: string;
  readonly layouts: readonly string[];
  readonly templates: readonly string[];
  readonly loadingFile?: string;
  readonly errorFile?: string;
  readonly notFoundFile?: string;
  readonly paramNames: readonly string[];
}

export interface CompiledTree {
  readonly rootDir: string;
  readonly routes: readonly RouteEntry[];
  readonly trie: RouteTrie;
  readonly rootNotFoundFile?: string;
}

export interface FsScanOptions {
  readonly extensions?: readonly string[];
  readonly ignorePatterns?: readonly RegExp[];
}

export interface ModuleEmitOptions {
  readonly importFrom?: string;
  readonly basePath?: string;
}

export interface HrefDiagnostic {
  readonly href: string;
  readonly line: number;
  readonly severity: "error" | "warning";
  readonly message: string;
}

const DEFAULT_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs"] as const;
const SPECIAL_STEMS = new Set([
  "page",
  "layout",
  "template",
  "loading",
  "error",
  "not-found"
]);
const BANNED_PARAM_NAMES = new Set(["__proto__", "constructor", "prototype"]);

function isWithinRoot(realRoot: string, targetPath: string): boolean {
  const realTarget = fs.realpathSync(targetPath);
  return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
}

function isIgnoredEntry(name: string, extra?: readonly RegExp[]): boolean {
  if (name.startsWith("_") || name.startsWith(".")) return true;
  if (/\.(?:test|spec)\.[jt]sx?$/i.test(name) || /\.d\.ts$/i.test(name)) return true;
  if (extra) {
    for (const re of extra) {
      if (re.test(name)) return true;
    }
  }
  return false;
}

function isGroupDir(segment: string): boolean {
  return segment.startsWith("(") && segment.endsWith(")") && segment.length > 2;
}

function getSegmentRank(seg: string): number {
  if (seg.startsWith("[[...") && seg.endsWith("]]")) return 3;
  if (seg.startsWith("[...") && seg.endsWith("]")) return 2;
  if (seg.startsWith("[") && seg.endsWith("]")) return 1;
  return 0;
}

function comparePatterns(a: string, b: string): number {
  const partsA = a === "/" ? [] : a.slice(1).split("/");
  const partsB = b === "/" ? [] : b.slice(1).split("/");
  const len = Math.min(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const segA = partsA[i]!;
    const segB = partsB[i]!;
    const rankDiff = getSegmentRank(segA) - getSegmentRank(segB);
    if (rankDiff !== 0) return rankDiff;
    if (segA !== segB) return segA < segB ? -1 : 1;
  }
  return partsA.length - partsB.length;
}

function extractParamNames(pattern: string): string[] {
  if (pattern === "/") return [];
  const names: string[] = [];
  for (const seg of pattern.slice(1).split("/")) {
    let name: string | null = null;
    if (seg.startsWith("[[...") && seg.endsWith("]]")) {
      name = seg.slice(5, -2);
    } else if (seg.startsWith("[...") && seg.endsWith("]")) {
      name = seg.slice(4, -1);
    } else if (seg.startsWith("[") && seg.endsWith("]")) {
      name = seg.slice(1, -1);
    }
    if (name !== null) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || BANNED_PARAM_NAMES.has(name)) {
        throw new Error(`Invalid FS route parameter '${name}' in '${pattern}'`);
      }
      names.push(name);
    }
  }
  return names;
}

function scanSpecialFiles(
  dirPath: string,
  allowedExts: ReadonlySet<string>
): { readonly page?: string; readonly boundary: SegmentFiles } {
  const found = new Map<string, string>();
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name);
    if (!allowedExts.has(ext)) continue;
    const stem = entry.name.slice(0, entry.name.length - ext.length);
    if (!SPECIAL_STEMS.has(stem)) continue;
    if (found.has(stem)) {
      throw new Error(
        `Duplicate App Router file '${stem}' in directory '${dirPath}'`
      );
    }
    found.set(stem, path.join(dirPath, entry.name));
  }
  return {
    page: found.get("page"),
    boundary: {
      layout: found.get("layout"),
      template: found.get("template"),
      loading: found.get("loading"),
      error: found.get("error"),
      notFound: found.get("not-found")
    }
  };
}

function scanRouteTree(
  rootDir: string,
  options: FsScanOptions = {}
): { readonly routes: readonly RouteEntry[]; readonly rootNotFoundFile?: string } {
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    throw new Error(`Route directory does not exist: ${rootDir}`);
  }
  const realRoot = fs.realpathSync(rootDir);
  const allowedExts = new Set(options.extensions ?? DEFAULT_EXTS);
  const entries: RouteEntry[] = [];
  const seenPatterns = new Map<string, string>();
  let rootNotFoundFile: string | undefined;

  function walk(
    dirPath: string,
    urlSegments: readonly string[],
    layouts: readonly string[],
    templates: readonly string[],
    nearestLoading: string | undefined,
    nearestError: string | undefined,
    nearestNotFound: string | undefined
  ): void {
    if (!isWithinRoot(realRoot, dirPath)) {
      throw new Error(`Route directory escape blocked: ${dirPath}`);
    }

    const { page, boundary } = scanSpecialFiles(dirPath, allowedExts);
    if (urlSegments.length === 0 && boundary.notFound && rootNotFoundFile === undefined) {
      rootNotFoundFile = boundary.notFound;
    }
    const nextLayouts = boundary.layout ? [...layouts, boundary.layout] : layouts;
    const nextTemplates = boundary.template ? [...templates, boundary.template] : templates;
    const nextLoading = boundary.loading ?? nearestLoading;
    const nextError = boundary.error ?? nearestError;
    const nextNotFound = boundary.notFound ?? nearestNotFound;

    if (page) {
      const pattern = normalizePathname("/" + urlSegments.join("/"), "never");
      const existing = seenPatterns.get(pattern);
      if (existing) {
        throw new Error(
          `Route path collision for '${pattern}': '${existing}' and '${page}'`
        );
      }
      seenPatterns.set(pattern, page);
      entries.push({
        id: pattern === "/" ? "index" : pattern.slice(1),
        pattern,
        pageFile: page,
        layouts: nextLayouts,
        templates: nextTemplates,
        loadingFile: nextLoading,
        errorFile: nextError,
        notFoundFile: nextNotFound,
        paramNames: extractParamNames(pattern)
      });
    }

    const children = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter(
        (item: { readonly name: string; isDirectory(): boolean }) =>
          item.isDirectory() && !isIgnoredEntry(item.name, options.ignorePatterns)
      )
      .sort((a: { readonly name: string }, b: { readonly name: string }) =>
        a.name === b.name ? 0 : a.name < b.name ? -1 : 1
      );

    for (const child of children) {
      const childPath = path.join(dirPath, child.name);
      const nextUrlSegments = isGroupDir(child.name)
        ? urlSegments
        : [...urlSegments, child.name];
      walk(
        childPath,
        nextUrlSegments,
        nextLayouts,
        nextTemplates,
        nextLoading,
        nextError,
        nextNotFound
      );
    }
  }

  walk(realRoot, [], [], [], undefined, undefined, undefined);
  entries.sort((a, b) => comparePatterns(a.pattern, b.pattern));
  return { routes: entries, rootNotFoundFile };
}

export function scanRouteDirectory(
  rootDir: string,
  options: FsScanOptions = {}
): readonly RouteEntry[] {
  return scanRouteTree(rootDir, options).routes;
}

export function compileRouteTree(
  rootDir: string,
  options: FsScanOptions = {}
): CompiledTree {
  const { routes, rootNotFoundFile } = scanRouteTree(rootDir, options);
  const records: RouteRecord[] = routes.map((entry) => ({
    id: entry.id,
    path: entry.pattern
  }));
  const trie = compileTrie(records);
  return {
    rootDir: fs.realpathSync(rootDir),
    routes,
    trie,
    ...(rootNotFoundFile ? { rootNotFoundFile } : {})
  };
}

function formatPosixImport(fromDir: string, filePath: string): string {
  const rel = path.relative(fromDir, filePath).split(path.sep).join("/");
  return rel.startsWith(".") ? rel : "./" + rel;
}

export function emitRouteModule(
  tree: CompiledTree,
  options: ModuleEmitOptions = {}
): string {
  const importBase = options.importFrom ?? tree.rootDir;
  const specMap = new Map<string, string>();
  const imports: string[] = [];

  function registerModule(filePath: string, prefix: string): string {
    const existing = specMap.get(filePath);
    if (existing) return existing;
    const ident = `${prefix}_${specMap.size}`;
    specMap.set(filePath, ident);
    imports.push(
      `import * as ${ident} from ${JSON.stringify(formatPosixImport(importBase, filePath))};`
    );
    return ident;
  }

  const rootNfMod = tree.rootNotFoundFile
    ? registerModule(tree.rootNotFoundFile, "nfroot")
    : null;

  const routeDefs = tree.routes.map((entry) => {
    const pageMod = registerModule(entry.pageFile, "page");
    const layoutMods = entry.layouts.map((f) => registerModule(f, "layout"));
    const templateMods = entry.templates.map((f) => registerModule(f, "tpl"));
    const loadingMod = entry.loadingFile ? registerModule(entry.loadingFile, "load") : null;
    const errorMod = entry.errorFile ? registerModule(entry.errorFile, "err") : null;
    const nfMod = entry.notFoundFile ? registerModule(entry.notFoundFile, "nf") : null;

    const fields = [
      `id: ${JSON.stringify(entry.id)}`,
      `path: ${JSON.stringify(entry.pattern)}`,
      `component: ${pageMod}.default`,
      `layouts: [${layoutMods.map((m) => `${m}.default`).join(", ")}]`,
      `templates: [${templateMods.map((m) => `${m}.default`).join(", ")}]`,
      loadingMod ? `loading: ${loadingMod}.default` : null,
      errorMod ? `error: ${errorMod}.default` : null,
      nfMod ? `notFound: ${nfMod}.default` : null,
      `meta: ${pageMod}.meta`,
      `assets: ${pageMod}.assets`,
      `load: ${pageMod}.load`,
      `onRouteTransitionStart: ${pageMod}.onRouteTransitionStart`,
      `onPreAnimationTransitionStart: ${pageMod}.onPreAnimationTransitionStart`,
      `onPreAnimationTransitionEnd: ${pageMod}.onPreAnimationTransitionEnd`,
      `onTransitionAnimationStart: ${pageMod}.onTransitionAnimationStart`,
      `onTransitionAnimationEnd: ${pageMod}.onTransitionAnimationEnd`,
      `onRouteTransitionEnd: ${pageMod}.onRouteTransitionEnd`
    ].filter(Boolean);

    return `  {\n    ${fields.join(",\n    ")}\n  }`;
  });

  const routerPkg = "@susanbdev/router";
  const defaultProps = [
    options.basePath ? `basePath: ${JSON.stringify(options.basePath)}` : null,
    rootNfMod ? `notFoundComponent: ${rootNfMod}.default` : null
  ]
    .filter(Boolean)
    .join(", ");

  return [
    `import { createRouter } from ${JSON.stringify(routerPkg)};`,
    ...imports,
    "",
    "export const routes = [",
    routeDefs.join(",\n"),
    "];",
    "",
    "export function createAppRouter(options = {}) {",
    `  return createRouter({ ${defaultProps ? `${defaultProps}, ` : ""}...options, routes });`,
    "}",
    ""
  ].join("\n");
}

export function emitRouteTypes(tree: CompiledTree): string {
  const pathUnion =
    tree.routes.length > 0
      ? tree.routes.map((r) => JSON.stringify(r.pattern)).join(" | ")
      : "never";

  const paramEntries = tree.routes.map((entry) => {
    if (entry.paramNames.length === 0) {
      return `  readonly ${JSON.stringify(entry.pattern)}: Record<string, never>;`;
    }
    const fields = entry.paramNames.map((name) => {
      if (entry.pattern.includes(`[[...${name}]]`)) {
        return `readonly ${name}?: readonly string[]`;
      }
      if (entry.pattern.includes(`[...${name}]`)) {
        return `readonly ${name}: readonly string[]`;
      }
      return `readonly ${name}: string`;
    });
    return `  readonly ${JSON.stringify(entry.pattern)}: { ${fields.join("; ")} };`;
  });

  return [
    `export type RoutePath = ${pathUnion};`,
    "",
    "export interface RouteParams {",
    ...paramEntries,
    "}",
    ""
  ].join("\n");
}

function computeLineNumber(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

const HREF_ATTR_RE =
  /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\})/g;

export function auditStaticHrefs(
  source: string,
  tree: CompiledTree,
  options: { readonly basePath?: string; readonly strict?: boolean } = {}
): readonly HrefDiagnostic[] {
  const diagnostics: HrefDiagnostic[] = [];
  HREF_ATTR_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = HREF_ATTR_RE.exec(source)) !== null) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").trim();
    const line = computeLineNumber(source, match.index);
    if (!raw || raw.startsWith("#") || raw.startsWith("?")) continue;

    if (/^https?:\/\//i.test(raw)) {
      let validExternal = false;
      try {
        const ext = new URL(raw);
        validExternal = ext.protocol === "http:" || ext.protocol === "https:";
      } catch {
        validExternal = false;
      }
      if (validExternal) continue;
      diagnostics.push({
        href: raw,
        line,
        severity: "error",
        message: `Malformed external href '${raw}'`
      });
      continue;
    }

    if (/^mailto:/i.test(raw)) {
      let validMail = false;
      try {
        const mail = new URL(raw);
        validMail = mail.protocol === "mailto:" && mail.pathname.length > 0;
      } catch {
        validMail = false;
      }
      if (validMail) continue;
      diagnostics.push({
        href: raw,
        line,
        severity: "error",
        message: `Malformed mailto href '${raw}'`
      });
      continue;
    }

    const lower = raw.replace(/\s+/g, "").toLowerCase();
    if (
      lower.startsWith("javascript:") ||
      lower.startsWith("data:") ||
      lower.startsWith("vbscript:") ||
      raw.startsWith("//") ||
      raw.startsWith("/\\")
    ) {
      diagnostics.push({
        href: raw,
        line,
        severity: "error",
        message: `Unsafe href scheme or protocol-relative target '${raw}'`
      });
      continue;
    }
    if (!raw.startsWith("/")) {
      diagnostics.push({
        href: raw,
        line,
        severity: "error",
        message: `Internal href '${raw}' must be root-relative starting with '/' for sanitizeHref compatibility`
      });
      continue;
    }

    const clean = sanitizeRouteUrl(raw);
    if (!clean) {
      diagnostics.push({
        href: raw,
        line,
        severity: "error",
        message: `Malformed route href '${raw}'`
      });
      continue;
    }

    const url = new URL(clean, "https://router.local");
    let pathname: string | null = url.pathname;
    if (options.basePath) {
      pathname = stripBasePath(url.pathname, options.basePath);
    }
    if (!pathname || !matchRoute(tree.trie, pathname)) {
      diagnostics.push({
        href: raw,
        line,
        severity: options.strict === false ? "warning" : "error",
        message: `Static href '${raw}' does not match any route in '${tree.rootDir}'`
      });
    }
  }

  return diagnostics;
}

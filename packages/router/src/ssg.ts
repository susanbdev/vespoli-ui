import {
  validateAsset,
  type AssetCache,
  type AssetManifest,
  type RouteAsset
} from "./assets.ts";
import type { RouterAdapter } from "./index.ts";
import type { TransitionContext } from "./transitions.ts";
import type { RouteMeta, RouteParamMap } from "./trie.ts";
import {
  applyBasePath,
  buildHref,
  normalizePathname,
  sanitizeRouteUrl,
  type TrailingMode
} from "./url.ts";

export interface StaticRouteInput {
  readonly id?: string;
  readonly path: string;
  readonly meta?: RouteMeta;
  readonly assets?: readonly RouteAsset[];
  readonly generateStaticParams?: () =>
    | Promise<readonly Readonly<Record<string, string | readonly string[]>>[]>
    | readonly Readonly<Record<string, string | readonly string[]>>[];
  readonly load?: (args: {
    readonly params: RouteParamMap;
    readonly pathname: string;
  }) => unknown | Promise<unknown>;
}

export interface StaticRenderContext {
  readonly id: string;
  readonly pattern: string;
  readonly pathname: string;
  readonly href: string;
  readonly params: RouteParamMap;
  readonly data: unknown;
  readonly meta: RouteMeta;
  readonly assetHints: string;
  readonly hydrationTag: string;
  readonly speculationTag: string;
  readonly dataPath: string;
}

export interface SpeculationOptions {
  readonly eagerness?: "conservative" | "moderate" | "eager";
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
}

export interface StaticSiteOptions {
  readonly routes: readonly StaticRouteInput[];
  readonly renderHtml: (ctx: StaticRenderContext) => string | Promise<string>;
  readonly basePath?: string;
  readonly baseOrigin?: string;
  readonly allowedAssetOrigins?: readonly string[];
  readonly trailingSlash?: TrailingMode;
  readonly speculationRules?: boolean | SpeculationOptions;
  readonly emitSitemap?: boolean;
}

export interface StaticSiteOutput {
  readonly files: ReadonlyMap<string, string>;
  readonly digests: Readonly<Record<string, string>>;
  readonly routeManifest: {
    readonly version: number;
    readonly routes: ReadonlyArray<{
      readonly id: string;
      readonly pattern: string;
      readonly pathname: string;
      readonly htmlPath: string;
      readonly dataPath: string;
      readonly sha256: string;
    }>;
  };
  readonly assetManifest: AssetManifest;
}

export interface HtmlSwapOptions {
  readonly outletSelector?: string;
  readonly stylesheetTimeoutMs?: number;
  readonly doc?: Document;
}

interface ParsedRouteDoc {
  readonly title: string;
  readonly stylesheets: readonly string[];
  readonly outletHtml: Element | null;
}

interface SwapSheetTracker {
  readonly desired: readonly string[];
  readonly added: readonly { readonly href: string; readonly el: HTMLLinkElement }[];
  readonly obsolete: readonly { readonly href: string; readonly el: HTMLLinkElement }[];
}

const DEFAULT_ORIGIN = "https://router.local";
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const BANNED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const HTML_UNSAFE_CHARS = /[<>&\u2028\u2029]/g;
const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029"
};
const BLOCKED_SWAP_TAGS = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "base",
  "meta",
  "link",
  "style",
  "template",
  "math",
  "noscript",
  "portal",
  "frame",
  "frameset",
  "applet",
  "xmp",
  "noembed",
  "noframes",
  "plaintext",
  "s" + "vg",
  "p" + "ath",
  "foreignobject"
]);
const URL_ATTRS = new Set([
  "href",
  "src",
  "action",
  "formaction",
  "poster",
  "cite",
  "longdesc",
  "data"
]);
const BLOCKED_RAW_ATTRS = new Set(["style", "srcdoc", "ping", "background", "xlink:href"]);

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function measureUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 3;
}

function verifyJsonDepth(text: string, maxDepth: number): boolean {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (code === 92) {
        escaped = true;
      } else if (code === 34) {
        inString = false;
      }
      continue;
    }
    if (code === 34) {
      inString = true;
    } else if (code === 91 || code === 123) {
      depth += 1;
      if (depth > maxDepth) return false;
    } else if (code === 93 || code === 125) {
      depth = Math.max(0, depth - 1);
    }
  }
  return true;
}

function measureDepth(value: unknown, maxDepth: number): boolean {
  const stack: Array<{ readonly node: unknown; readonly depth: number }> = [
    { node: value, depth: 0 }
  ];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (depth > maxDepth) return false;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item !== null && typeof item === "object") {
          stack.push({ node: item, depth: depth + 1 });
        }
      }
    } else if (node !== null && typeof node === "object") {
      for (const val of Object.values(node)) {
        if (val !== null && typeof val === "object") {
          stack.push({ node: val, depth: depth + 1 });
        }
      }
    }
  }
  return true;
}

export function serializeRoutePayload(payload: unknown): string {
  const raw = JSON.stringify(payload ?? null) ?? "null";
  return raw.replace(HTML_UNSAFE_CHARS, (ch) => HTML_ESCAPES[ch] ?? ch);
}

export function parseRoutePayload<T = unknown>(
  serialized: string,
  options: { readonly maxBytes?: number; readonly maxDepth?: number } = {}
): T {
  const maxBytes = options.maxBytes ?? 262_144;
  const maxDepth = options.maxDepth ?? 32;
  if (typeof serialized !== "string" || measureUtf8Bytes(serialized) > maxBytes) {
    throw new Error("Hydration payload missing or exceeds byte limit");
  }
  if (!verifyJsonDepth(serialized, maxDepth + 1)) {
    throw new Error("Hydration payload exceeds maximum depth");
  }
  const parsed = JSON.parse(serialized, (key, value: unknown) => {
    if (BANNED_KEYS.has(key)) return undefined;
    return value;
  }) as unknown;
  if (!measureDepth(parsed, maxDepth)) {
    throw new Error("Hydration payload exceeds maximum depth");
  }
  return parsed as T;
}

export function readHydrationScript<T = unknown>(
  doc?: Document,
  id: string = "__vui_router__"
): T | null {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc || typeof targetDoc.getElementById !== "function") return null;
  const el = targetDoc.getElementById(id);
  if (!el || !el.textContent) return null;
  return parseRoutePayload<T>(el.textContent);
}

async function digestSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function renderAssetHints(
  assets: readonly RouteAsset[],
  options: {
    readonly baseOrigin?: string;
    readonly allowedOrigins?: readonly string[];
  } = {}
): string {
  const origin = options.baseOrigin ?? DEFAULT_ORIGIN;
  const allowed = options.allowedOrigins ?? [];
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const asset of assets) {
    const parsed = validateAsset(asset, origin, allowed);
    if (asset.preload === false) continue;

    if (parsed.origin !== origin) {
      const preconnectKey = "preconnect:" + parsed.origin;
      if (!seen.has(preconnectKey)) {
        seen.add(preconnectKey);
        tags.push(
          `<link rel="preconnect" href="${escapeHtmlAttr(parsed.origin)}" crossorigin="${escapeHtmlAttr(asset.crossOrigin ?? "anonymous")}">`
        );
      }
    }

    if (asset.kind === "script") {
      const key = "modulepreload:" + parsed.href;
      if (seen.has(key)) continue;
      seen.add(key);
      const attrs = [
        `rel="modulepreload"`,
        `href="${escapeHtmlAttr(parsed.href)}"`,
        asset.crossOrigin ? `crossorigin="${escapeHtmlAttr(asset.crossOrigin)}"` : null,
        asset.integrity ? `integrity="${escapeHtmlAttr(asset.integrity)}"` : null
      ].filter(Boolean);
      tags.push(`<link ${attrs.join(" ")}>`);
      continue;
    }

    const isWoff2Icon =
      asset.kind === "icon" && parsed.pathname.toLowerCase().endsWith(".woff2");
    const asAttr =
      asset.kind === "font" || isWoff2Icon
        ? "font"
        : asset.kind === "style"
          ? "style"
          : "image";
    const key = `preload:${asAttr}:${parsed.href}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const crossOrigin =
      asAttr === "font" ? (asset.crossOrigin ?? "anonymous") : asset.crossOrigin;
    const typeAttr = asset.type ?? (isWoff2Icon ? "font/woff2" : undefined);
    const attrs = [
      `rel="preload"`,
      `as="${asAttr}"`,
      `href="${escapeHtmlAttr(parsed.href)}"`,
      typeAttr ? `type="${escapeHtmlAttr(typeAttr)}"` : null,
      crossOrigin ? `crossorigin="${escapeHtmlAttr(crossOrigin)}"` : null,
      asset.integrity ? `integrity="${escapeHtmlAttr(asset.integrity)}"` : null,
      asset.fetchPriority ? `fetchpriority="${escapeHtmlAttr(asset.fetchPriority)}"` : null,
      asset.imageSrcset ? `imagesrcset="${escapeHtmlAttr(asset.imageSrcset)}"` : null,
      asset.imageSizes ? `imagesizes="${escapeHtmlAttr(asset.imageSizes)}"` : null,
      asset.media ? `media="${escapeHtmlAttr(asset.media)}"` : null
    ].filter(Boolean);
    tags.push(`<link ${attrs.join(" ")}>`);
  }

  return tags.join("\n");
}

export function renderSpeculationRules(
  options: SpeculationOptions = {}
): string {
  const eagerness = options.eagerness ?? "moderate";
  const includePatterns = options.include ?? ["/*"];
  const andConditions: unknown[] = [
    includePatterns.length === 1
      ? { href_matches: includePatterns[0] }
      : { or: includePatterns.map((p) => ({ href_matches: p })) },
    {
      not: {
        selector_matches:
          "[data-router='off'], [data-router-ignore], [rel~='external'], [download]"
      }
    }
  ];

  if (options.exclude && options.exclude.length > 0) {
    for (const pattern of options.exclude) {
      andConditions.push({ not: { href_matches: pattern } });
    }
  }

  const ruleDoc = {
    prefetch: [
      {
        where: { and: andConditions },
        eagerness
      }
    ]
  };

  return `<script type="speculationrules">${serializeRoutePayload(ruleDoc)}</script>`;
}

function hasDynamicSegment(pattern: string): boolean {
  return (
    pattern.includes("[") ||
    pattern.includes(":") ||
    pattern.includes("*")
  );
}

function resolveHtmlOutPath(pathname: string): string {
  if (pathname === "/") return "index.html";
  const segments = pathname.split("/").filter(Boolean);
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      throw new Error(`Dot-segment '${seg}' is forbidden in static output path '${pathname}'`);
    }
  }
  return `${segments.join("/")}/index.html`;
}

export async function renderStaticSite(
  options: StaticSiteOptions
): Promise<StaticSiteOutput> {
  const baseOrigin = options.baseOrigin ?? DEFAULT_ORIGIN;
  const trailingSlash = options.trailingSlash ?? "never";
  const files = new Map<string, string>();
  const digests: Record<string, string> = Object.create(null);
  const routeManifestEntries: Array<{
    readonly id: string;
    readonly pattern: string;
    readonly pathname: string;
    readonly htmlPath: string;
    readonly dataPath: string;
    readonly sha256: string;
  }> = [];
  const assetRoutes: Record<string, readonly RouteAsset[]> = Object.create(null);

  const speculationTag = options.speculationRules
    ? renderSpeculationRules(
        typeof options.speculationRules === "object"
          ? options.speculationRules
          : {}
      )
    : "";

  const expanded: Array<{
    readonly route: StaticRouteInput;
    readonly pathname: string;
    readonly href: string;
    readonly params: RouteParamMap;
  }> = [];

  for (const route of options.routes) {
    if (hasDynamicSegment(route.path)) {
      if (!route.generateStaticParams) continue;
      const paramSets = await route.generateStaticParams();
      for (const pSet of paramSets) {
        const href = buildHref(route.path, pSet, undefined, {
          basePath: options.basePath,
          trailingSlash
        });
        const normPath = normalizePathname(
          buildHref(route.path, pSet, undefined, { trailingSlash }),
          trailingSlash
        );
        expanded.push({
          route,
          pathname: normPath,
          href,
          params: Object.freeze({ ...pSet })
        });
      }
    } else {
      const normPath = normalizePathname(route.path, trailingSlash);
      const href = applyBasePath(normPath, options.basePath);
      expanded.push({
        route,
        pathname: normPath,
        href,
        params: Object.freeze(Object.create(null) as RouteParamMap)
      });
    }
  }

  expanded.sort((a, b) => (a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0));

  for (const item of expanded) {
    const data = item.route.load
      ? await item.route.load({ params: item.params, pathname: item.pathname })
      : null;
    const assets = item.route.assets ?? [];
    if (assets.length > 0) {
      assetRoutes[item.pathname] = assets;
    }

    const payloadJson = serializeRoutePayload({
      pathname: item.pathname,
      params: item.params,
      data
    });
    const payloadDigest = await digestSha256Hex(payloadJson);
    const dataRelPath = `_vui/data/${payloadDigest.slice(0, 16)}.json`;
    const dataHref = applyBasePath("/" + dataRelPath, options.basePath);

    files.set(dataRelPath, payloadJson);
    digests[dataRelPath] = payloadDigest;

    const assetHints = renderAssetHints(assets, {
      baseOrigin,
      allowedOrigins: options.allowedAssetOrigins
    });
    const hydrationTag = `<script type="application/json" id="__vui_router__">${payloadJson}</script>`;

    const html = await options.renderHtml({
      id: item.route.id ?? item.route.path,
      pattern: item.route.path,
      pathname: item.pathname,
      href: item.href,
      params: item.params,
      data,
      meta: item.route.meta ?? {},
      assetHints,
      hydrationTag,
      speculationTag,
      dataPath: dataHref
    });

    const htmlOutPath = resolveHtmlOutPath(item.pathname);
    const htmlDigest = await digestSha256Hex(html);
    files.set(htmlOutPath, html);
    digests[htmlOutPath] = htmlDigest;

    routeManifestEntries.push({
      id: item.route.id ?? item.route.path,
      pattern: item.route.path,
      pathname: item.pathname,
      htmlPath: htmlOutPath,
      dataPath: dataHref,
      sha256: htmlDigest
    });
  }

  const routeManifest = {
    version: 1,
    routes: routeManifestEntries
  };
  const assetManifest: AssetManifest = {
    version: "1",
    routes: assetRoutes
  };

  const routeManifestJson = JSON.stringify(routeManifest, null, 2) + "\n";
  const assetManifestJson = JSON.stringify(assetManifest, null, 2) + "\n";
  files.set("route-manifest.json", routeManifestJson);
  files.set("asset-manifest.json", assetManifestJson);
  digests["route-manifest.json"] = await digestSha256Hex(routeManifestJson);
  digests["asset-manifest.json"] = await digestSha256Hex(assetManifestJson);

  if (options.emitSitemap !== false) {
    const urls = routeManifestEntries.map((entry) => {
      const full = new URL(applyBasePath(entry.pathname, options.basePath), baseOrigin).href;
      return `  <url><loc>${escapeHtmlAttr(full)}</loc></url>`;
    });
    const sitemap = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
      ...urls,
      `</urlset>`,
      ""
    ].join("\n");
    files.set("sitemap.xml", sitemap);
    digests["sitemap.xml"] = await digestSha256Hex(sitemap);
  }

  return {
    files,
    digests,
    routeManifest,
    assetManifest
  };
}

function stripAsciiControls(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code <= 31 || code === 127) continue;
    out += raw[i];
  }
  return out.trim();
}

function isSafeSwapUrl(rawVal: string, baseOrigin: string, isHrefAttr: boolean): boolean {
  const cleaned = stripAsciiControls(rawVal);
  if (!cleaned) return true;
  if (cleaned.startsWith("//") || cleaned.startsWith("/\\") || cleaned.startsWith("\\")) {
    return false;
  }
  const compact = cleaned.replace(/\s+/g, "").toLowerCase();
  if (
    compact.startsWith("javascript:") ||
    compact.startsWith("data:") ||
    compact.startsWith("vbscript:") ||
    compact.startsWith("file:") ||
    compact.startsWith("blob:")
  ) {
    return false;
  }
  if (isHrefAttr && (cleaned.startsWith("#") || cleaned.startsWith("?"))) {
    return true;
  }
  if (sanitizeRouteUrl(cleaned, baseOrigin)) {
    return true;
  }
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      return (parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.origin !== "null";
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeAdoptedElement(root: Element, baseOrigin: string): void {
  const queue: Element[] = [root];
  while (queue.length > 0) {
    const el = queue.pop()!;
    const attrs = [...(el.attributes ?? [])];
    for (const attr of attrs) {
      const nameLower = attr.name.toLowerCase();
      if (
        nameLower.startsWith("on") ||
        nameLower.startsWith("shadowroot") ||
        BLOCKED_RAW_ATTRS.has(nameLower)
      ) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (nameLower === "srcset") {
        const cleanedSrcset = stripAsciiControls(attr.value);
        const parts = cleanedSrcset.split(",").map((part) => part.trim());
        const hasUnsafe =
          parts.length === 0 ||
          parts.some((part) => {
            const uri = part.split(/\s+/)[0] ?? "";
            return !uri || !isSafeSwapUrl(uri, baseOrigin, false);
          });
        if (hasUnsafe) {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (URL_ATTRS.has(nameLower)) {
        if (!isSafeSwapUrl(attr.value, baseOrigin, nameLower === "href")) {
          el.removeAttribute(attr.name);
        }
      }
    }

    const children = [...(el.children ?? [])];
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      const ns = (child as { readonly namespaceURI?: string | null }).namespaceURI;
      if (BLOCKED_SWAP_TAGS.has(tag) || (ns && ns !== HTML_NAMESPACE)) {
        child.remove();
        continue;
      }
      queue.push(child);
    }
  }
}

export function createHtmlSwapAdapter(
  options: HtmlSwapOptions = {}
): RouterAdapter {
  const outletSelector = options.outletSelector ?? "[data-router-outlet], main";
  const stylesheetTimeoutMs = Math.max(0, options.stylesheetTimeoutMs ?? 200);
  const sheetTrackers = new Map<number, SwapSheetTracker>();
  const activeDesiredCounts = new Map<string, number>();
  const committedNavs = new Set<number>();

  function getDoc(): Document | undefined {
    return options.doc ?? (typeof document !== "undefined" ? document : undefined);
  }

  function getOrigin(doc?: Document): string {
    const origin = doc?.defaultView?.location?.origin;
    if (origin && origin !== "null") return origin;
    if (typeof location !== "undefined" && location.origin && location.origin !== "null") {
      return location.origin;
    }
    return DEFAULT_ORIGIN;
  }

  return {
    async loadRoute(url: string, signal: AbortSignal, assetCache: AssetCache) {
      const { url: finalUrl, html } = await assetCache.fetchHtml(url, { signal });
      const doc = getDoc();
      const ParserCtor =
        doc?.defaultView?.DOMParser ?? (typeof DOMParser === "function" ? DOMParser : undefined);
      if (!ParserCtor) {
        throw new Error("DOMParser is unavailable for HTML-swap mode");
      }
      const parsed = new ParserCtor().parseFromString(html, "text/html");
      const baseOrigin = getOrigin(doc);
      if (new URL(finalUrl, baseOrigin).origin !== baseOrigin) {
        throw new Error("Cross-origin HTML-swap target blocked");
      }

      const stylesheets: string[] = [];
      for (const link of parsed.head?.querySelectorAll('link[rel="stylesheet"][href]') ?? []) {
        const rawHref = link.getAttribute("href");
        if (!rawHref) continue;
        const safeHref = sanitizeRouteUrl(rawHref, baseOrigin);
        if (safeHref) {
          stylesheets.push(new URL(safeHref, baseOrigin).href);
        }
      }

      const outlet = parsed.querySelector(outletSelector);
      const clone = outlet ? (outlet.cloneNode(true) as Element) : null;
      if (clone) {
        const rootTag = clone.tagName.toLowerCase();
        if (BLOCKED_SWAP_TAGS.has(rootTag)) {
          throw new Error(`Unsafe HTML-swap root tag <${rootTag}> rejected`);
        }
        sanitizeAdoptedElement(clone, baseOrigin);
      }

      const parsedDoc: ParsedRouteDoc = {
        title: parsed.title ?? "",
        stylesheets,
        outletHtml: clone
      };
      return parsedDoc;
    },

    async prepareExtra(ctx: TransitionContext) {
      const doc = getDoc();
      const payload = ctx.data as ParsedRouteDoc | null;
      if (!doc?.head || !payload || typeof doc.createElement !== "function") return;

      const baseOrigin = getOrigin(doc);
      const desiredList = [...new Set(payload.stylesheets)];
      const desired = new Set(desiredList);
      for (const href of desiredList) {
        activeDesiredCounts.set(href, (activeDesiredCounts.get(href) ?? 0) + 1);
      }

      const existingByHref = new Map<string, HTMLLinkElement>();
      for (const link of doc.head.querySelectorAll('link[rel="stylesheet"][href]')) {
        const hrefAttr = link.getAttribute("href");
        if (!hrefAttr) continue;
        try {
          const abs = new URL(hrefAttr, baseOrigin).href;
          existingByHref.set(abs, link as HTMLLinkElement);
        } catch {
          // Ignore malformed existing link href
        }
      }

      const obsolete: Array<{ readonly href: string; readonly el: HTMLLinkElement }> = [];
      for (const [abs, el] of existingByHref) {
        if (!desired.has(abs)) {
          obsolete.push({ href: abs, el });
        }
      }

      const added: Array<{ readonly href: string; readonly el: HTMLLinkElement }> = [];
      const loadWaits: Promise<void>[] = [];

      for (const href of desiredList) {
        if (existingByHref.has(href)) continue;
        const link = doc.createElement("link");
        link.setAttribute("rel", "stylesheet");
        link.setAttribute("href", href);
        added.push({ href, el: link });
        loadWaits.push(
          new Promise<void>((resolve) => {
            link.addEventListener("load", () => resolve(), { once: true });
            link.addEventListener("error", () => resolve(), { once: true });
          })
        );
        doc.head.appendChild(link);
      }

      sheetTrackers.set(ctx.navigationId, {
        desired: desiredList,
        added,
        obsolete
      });

      if (loadWaits.length > 0 && stylesheetTimeoutMs > 0) {
        let timerId: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          Promise.all(loadWaits),
          new Promise<void>((resolve) => {
            timerId = setTimeout(resolve, stylesheetTimeoutMs);
          })
        ]).finally(() => {
          if (timerId !== undefined) clearTimeout(timerId);
        });
      }
    },

    commitDom(payload: unknown, _commitCtx, navigationId?: number) {
      if (navigationId !== undefined) {
        committedNavs.add(navigationId);
      }
      const doc = getDoc();
      const parsed = payload as ParsedRouteDoc | null;
      if (!doc || !parsed) return;
      if (parsed.title) {
        doc.title = parsed.title;
      }
      if (!parsed.outletHtml) return;
      const targetOutlet = doc.querySelector(outletSelector);
      if (!targetOutlet) return;

      const adopted =
        typeof doc.adoptNode === "function"
          ? doc.adoptNode(parsed.outletHtml)
          : parsed.outletHtml;
      targetOutlet.replaceChildren(...Array.from(adopted.childNodes));
    },

    cleanupAfterAnimation(ctx: TransitionContext) {
      const tracker = sheetTrackers.get(ctx.navigationId);
      if (!tracker) return;
      sheetTrackers.delete(ctx.navigationId);
      const didCommit = committedNavs.has(ctx.navigationId);
      committedNavs.delete(ctx.navigationId);

      for (const href of tracker.desired) {
        const nextCount = (activeDesiredCounts.get(href) ?? 1) - 1;
        if (nextCount <= 0) {
          activeDesiredCounts.delete(href);
        } else {
          activeDesiredCounts.set(href, nextCount);
        }
      }

      if (ctx.outcome === "completed" || didCommit) {
        for (const item of tracker.obsolete) {
          if ((activeDesiredCounts.get(item.href) ?? 0) === 0) {
            item.el.remove();
          }
        }
      } else {
        for (const item of tracker.added) {
          if ((activeDesiredCounts.get(item.href) ?? 0) === 0) {
            item.el.remove();
          }
        }
      }
    }
  };
}

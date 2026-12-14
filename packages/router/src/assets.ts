import { sanitizeRouteUrl } from "./url.ts";

export type AssetKind = "image" | "font" | "icon" | "style" | "script";
export type AssetPriority = "high" | "low" | "auto";
export type PrefetchMode = "intent" | "viewport" | "render" | "none";

export interface RouteAsset {
  readonly url: string;
  readonly kind: AssetKind;
  readonly crossOrigin?: "anonymous" | "use-credentials";
  readonly integrity?: string;
  readonly fetchPriority?: AssetPriority;
  readonly decodeBeforeSwap?: boolean;
  readonly imageSrcset?: string;
  readonly imageSizes?: string;
  readonly media?: string;
  readonly fontFamily?: string;
  readonly fontWeight?: string;
  readonly fontStyle?: string;
  readonly type?: string;
  readonly preload?: boolean;
}

export interface AssetManifest {
  readonly version?: string;
  readonly routes: Readonly<Record<string, readonly RouteAsset[]>>;
}

export interface AssetCacheOptions {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
  readonly allowedOrigins?: readonly string[];
  readonly cachePrefix?: string;
  readonly version?: string;
  readonly useCacheStorage?: boolean;
  readonly dedupeInFlight?: boolean;
  readonly defaultTtlMs?: number;
  readonly doc?: Document;
  readonly fetchFn?: typeof fetch;
}

export interface AssetPrepResult {
  readonly readyCount: number;
  readonly timedOut: boolean;
  readonly aborted: boolean;
}

export interface AssetStats {
  readonly memoryEntries: number;
  readonly memoryBytes: number;
  readonly inFlight: number;
  readonly hits: number;
  readonly misses: number;
}

export interface AssetCache {
  fetchJson<T = unknown>(
    url: string,
    options?: { readonly signal?: AbortSignal; readonly ttlMs?: number }
  ): Promise<T>;
  fetchHtml(
    url: string,
    options?: { readonly signal?: AbortSignal; readonly ttlMs?: number }
  ): Promise<{ readonly url: string; readonly html: string }>;
  preload(
    assets: readonly RouteAsset[],
    options?: { readonly signal?: AbortSignal }
  ): Promise<void>;
  prepare(
    assets: readonly RouteAsset[],
    options?: { readonly signal?: AbortSignal; readonly timeoutMs?: number }
  ): Promise<AssetPrepResult>;
  invalidate(url?: string): Promise<void>;
  getStats(): AssetStats;
}

export interface PrefetchOptions {
  readonly mode?: PrefetchMode;
  readonly dwellMs?: number;
  readonly maxConcurrent?: number;
  readonly doc?: Document;
  readonly shouldPrefetch?: (href: string, anchor: Element) => boolean;
  readonly onPrefetch: (href: string, anchor: Element | null) => Promise<void> | void;
}

export interface PrefetchQueue {
  enqueue(href: string, anchor?: Element | null, priority?: "intent" | "viewport"): void;
  setActiveNavigation(active: boolean): void;
  attach(): void;
  detach(): void;
  isDisabledByNetwork(): boolean;
}

interface CacheRecord {
  readonly value: unknown;
  readonly bytes: number;
  readonly expiresAt: number;
}

interface NetworkInfo {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

const DEFAULT_ORIGIN = "https://router.local";
const VECTOR_EXT = "." + "svg";
const VECTOR_MIME = "image/" + "svg+xml";
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const injectedHints = new WeakMap<Document, Set<string>>();

function baseOriginFromDoc(doc?: Document): string {
  const origin = doc?.defaultView?.location?.origin;
  if (origin && origin !== "null") return origin;
  if (typeof location !== "undefined" && location.origin && location.origin !== "null") {
    return location.origin;
  }
  return DEFAULT_ORIGIN;
}

export function validateAsset(
  asset: RouteAsset,
  baseOrigin: string = DEFAULT_ORIGIN,
  allowedOrigins?: readonly string[]
): URL {
  if (!asset || typeof asset.url !== "string" || !asset.url.trim()) {
    throw new Error("Asset URL must be a non-empty string");
  }
  const raw = asset.url.trim();
  if (raw.startsWith("//") || raw.startsWith("/\\") || raw.startsWith("\\")) {
    throw new Error(`Protocol-relative asset URL is disallowed: ${asset.url}`);
  }
  const compact = raw.replace(/\s+/g, "").toLowerCase();
  if (
    compact.startsWith("javascript:") ||
    compact.startsWith("data:") ||
    compact.startsWith("blob:") ||
    compact.startsWith("vbscript:")
  ) {
    throw new Error(`Disallowed asset URL scheme: ${asset.url}`);
  }
  if (asset.type && asset.type.toLowerCase().includes(VECTOR_MIME)) {
    throw new Error("Vector assets are prohibited under Law 5");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw, baseOrigin);
  } catch {
    throw new Error(`Invalid asset URL: ${asset.url}`);
  }
  const isLocalHttp = parsed.protocol === "http:" && parsed.origin === baseOrigin;
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw new Error(`Remote asset URL must use HTTPS or same origin: ${asset.url}`);
  }
  if (allowedOrigins && allowedOrigins.length > 0) {
    const isAllowed =
      parsed.origin === baseOrigin || allowedOrigins.includes(parsed.origin);
    if (!isAllowed) {
      throw new Error(`Remote asset origin '${parsed.origin}' is not allowlisted`);
    }
  }
  if (parsed.pathname.toLowerCase().endsWith(VECTOR_EXT)) {
    throw new Error(`Vector asset path '${parsed.pathname}' is prohibited under Law 5`);
  }
  return parsed;
}

function estimateBytes(value: unknown): number {
  if (typeof value === "string") return value.length * 2;
  if (value && typeof value === "object") {
    try {
      return JSON.stringify(value).length * 2;
    } catch {
      return 1024;
    }
  }
  return 256;
}

function isCacheableHeader(headers: Headers): boolean {
  const cc = (headers.get("cache-control") ?? "").toLowerCase();
  return !cc.includes("no-store") && !cc.includes("private");
}

function resolveDoc(explicit?: Document): Document | undefined {
  if (explicit) return explicit;
  return typeof document !== "undefined" ? document : undefined;
}

function injectHeadLink(
  doc: Document,
  key: string,
  attrs: Record<string, string | undefined>
): void {
  if (!doc.head || typeof doc.createElement !== "function") return;
  let seen = injectedHints.get(doc);
  if (!seen) {
    seen = new Set<string>();
    injectedHints.set(doc, seen);
  }
  if (seen.has(key)) return;
  seen.add(key);

  const link = doc.createElement("link");
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined) {
      link.setAttribute(k, v);
    }
  }
  doc.head.appendChild(link);
}

export function createAssetCache(options: AssetCacheOptions = {}): AssetCache {
  const maxEntries = Math.max(1, options.maxEntries ?? 64);
  const maxBytes = Math.max(4096, options.maxBytes ?? 16 * 1024 * 1024);
  const cachePrefix = options.cachePrefix ?? "vui-router-assets";
  const version = options.version ?? "v1";
  const cacheName = `${cachePrefix}-${version}`;
  const useCacheStorage = options.useCacheStorage === true;
  const dedupeInFlight = options.dedupeInFlight !== false;
  const defaultTtlMs = options.defaultTtlMs ?? 30_000;
  const doc = resolveDoc(options.doc);
  const baseOrigin = baseOriginFromDoc(doc);

  const memory = new Map<string, CacheRecord>();
  const inFlight = new Map<
    string,
    {
      readonly promise: Promise<unknown>;
      readonly controller: AbortController;
      waiters: number;
    }
  >();
  let memoryBytes = 0;
  let hits = 0;
  let misses = 0;
  let cacheCleanupStarted = false;

  function evictIfNeeded(): void {
    while (memory.size > maxEntries || memoryBytes > maxBytes) {
      const oldestKey = memory.keys().next().value;
      if (oldestKey === undefined) break;
      const entry = memory.get(oldestKey);
      memory.delete(oldestKey);
      if (entry) memoryBytes = Math.max(0, memoryBytes - entry.bytes);
    }
  }

  function readMemory(key: string): unknown | undefined {
    const entry = memory.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt < Date.now()) {
      memory.delete(key);
      memoryBytes = Math.max(0, memoryBytes - entry.bytes);
      return undefined;
    }
    memory.delete(key);
    memory.set(key, entry);
    return entry.value;
  }

  function writeMemory(key: string, value: unknown, ttlMs: number): void {
    const existing = memory.get(key);
    if (existing) {
      memory.delete(key);
      memoryBytes = Math.max(0, memoryBytes - existing.bytes);
    }
    const bytes = estimateBytes(value);
    if (bytes > maxBytes) return;
    memory.set(key, {
      value,
      bytes,
      expiresAt: Date.now() + Math.max(0, ttlMs)
    });
    memoryBytes += bytes;
    evictIfNeeded();
  }

  async function pruneOldCacheBuckets(): Promise<void> {
    if (!useCacheStorage || cacheCleanupStarted || typeof caches === "undefined") {
      return;
    }
    cacheCleanupStarted = true;
    try {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(cachePrefix + "-") && name !== cacheName)
          .map((name) => caches.delete(name))
      );
    } catch {
      // Fail soft if Cache Storage access is blocked
    }
  }

  async function readCacheStorage(url: string): Promise<Response | null> {
    if (!useCacheStorage || typeof caches === "undefined") return null;
    try {
      const box = await caches.open(cacheName);
      const match = await box.match(url);
      if (!match || match.type === "opaque" || !isCacheableHeader(match.headers)) {
        return null;
      }
      return match;
    } catch {
      return null;
    }
  }

  async function writeCacheStorage(url: string, res: Response): Promise<void> {
    if (!useCacheStorage || typeof caches === "undefined") return;
    if (!res.ok || res.type === "opaque" || !isCacheableHeader(res.headers)) return;
    void pruneOldCacheBuckets();
    try {
      const box = await caches.open(cacheName);
      await box.put(url, res.clone());
    } catch {
      // Fail soft on QuotaExceededError / SecurityError
    }
  }

  function resolveFetch(): typeof fetch {
    if (options.fetchFn) return options.fetchFn;
    if (typeof fetch !== "function") {
      throw new Error("Fetch API is unavailable in this runtime");
    }
    return fetch;
  }

  function awaitWithCallerAbort<T>(
    promise: Promise<T>,
    signal: AbortSignal | undefined,
    onCallerAbort: () => void
  ): Promise<T> {
    if (!signal) return promise;
    if (signal.aborted) {
      onCallerAbort();
      return Promise.reject(new Error("Asset request aborted"));
    }
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const handleAbort = () => {
        if (settled) return;
        settled = true;
        onCallerAbort();
        reject(new Error("Asset request aborted"));
      };
      signal.addEventListener("abort", handleAbort, { once: true });
      promise.then(
        (val) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", handleAbort);
          resolve(val);
        },
        (err) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", handleAbort);
          reject(err);
        }
      );
    });
  }

  function runSingleFlight<T>(
    key: string,
    signal: AbortSignal | undefined,
    work: (sharedSignal: AbortSignal) => Promise<T>
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new Error("Asset request aborted"));
    }

    let entry = dedupeInFlight ? inFlight.get(key) : undefined;
    if (entry) {
      hits += 1;
      entry.waiters += 1;
    } else {
      misses += 1;
      const controller = new AbortController();
      const promise = work(controller.signal).finally(() => {
        if (dedupeInFlight) {
          inFlight.delete(key);
        }
      });
      entry = { promise, controller, waiters: 1 };
      if (dedupeInFlight) {
        inFlight.set(key, entry);
      }
    }

    const activeEntry = entry;
    let released = false;
    const releaseWaiter = (abortIfEmpty: boolean) => {
      if (released) return;
      released = true;
      activeEntry.waiters = Math.max(0, activeEntry.waiters - 1);
      if (abortIfEmpty && activeEntry.waiters === 0) {
        activeEntry.controller.abort("all-waiters-aborted");
        if (dedupeInFlight && inFlight.get(key) === activeEntry) {
          inFlight.delete(key);
        }
      }
    };

    const guarded = (activeEntry.promise as Promise<T>).finally(() => {
      releaseWaiter(false);
    });

    return awaitWithCallerAbort(guarded, signal, () => releaseWaiter(true));
  }

  async function fetchJson<T = unknown>(
    rawUrl: string,
    opts: { readonly signal?: AbortSignal; readonly ttlMs?: number } = {}
  ): Promise<T> {
    const validated = validateAsset(
      { url: rawUrl, kind: "script" },
      baseOrigin,
      options.allowedOrigins
    );
    const cacheKey = "json:" + validated.href;
    const cached = readMemory(cacheKey);
    if (cached !== undefined) {
      hits += 1;
      return cached as T;
    }
    const ttlMs = opts.ttlMs ?? defaultTtlMs;

    return runSingleFlight(cacheKey, opts.signal, async (sharedSignal) => {
      const stored = await readCacheStorage(validated.href);
      if (stored) {
        const text = await stored.text();
        if (text.length <= MAX_JSON_BYTES) {
          const parsed = JSON.parse(text, safeJsonReviver) as T;
          writeMemory(cacheKey, parsed, ttlMs);
          return parsed;
        }
      }

      const fetchImpl = resolveFetch();
      const sameOrigin = validated.origin === baseOrigin;
      const res = await fetchImpl(validated.href, {
        signal: sharedSignal,
        credentials: sameOrigin ? "same-origin" : "omit",
        headers: { accept: "application/json" }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching JSON asset ${validated.href}`);
      }
      if (res.type === "opaque") {
        throw new Error("Refusing opaque response for JSON payload");
      }
      const text = await res.text();
      if (text.length > MAX_JSON_BYTES) {
        throw new Error("JSON payload exceeded size ceiling");
      }
      const parsed = JSON.parse(text, safeJsonReviver) as T;
      writeMemory(cacheKey, parsed, ttlMs);
      await writeCacheStorage(
        validated.href,
        new Response(text, {
          status: 200,
          headers: {
            "content-type": "application/json",
            "cache-control": res.headers.get("cache-control") ?? "public, max-age=60"
          }
        })
      );
      return parsed;
    });
  }

  async function fetchHtml(
    rawUrl: string,
    opts: { readonly signal?: AbortSignal; readonly ttlMs?: number } = {}
  ): Promise<{ readonly url: string; readonly html: string }> {
    const safeRel = sanitizeRouteUrl(rawUrl, baseOrigin);
    if (!safeRel) {
      throw new Error(`Unsafe HTML route URL: ${rawUrl}`);
    }
    const targetUrl = new URL(safeRel, baseOrigin);
    const cacheKey = "html:" + targetUrl.href;
    const cached = readMemory(cacheKey);
    if (cached !== undefined) {
      hits += 1;
      return cached as { readonly url: string; readonly html: string };
    }
    const ttlMs = opts.ttlMs ?? defaultTtlMs;

    return runSingleFlight(cacheKey, opts.signal, async (sharedSignal) => {
      const stored = await readCacheStorage(targetUrl.href);
      if (stored) {
        const html = await stored.text();
        if (html.length <= MAX_HTML_BYTES) {
          const record = { url: targetUrl.href, html };
          writeMemory(cacheKey, record, ttlMs);
          return record;
        }
      }

      const fetchImpl = resolveFetch();
      const res = await fetchImpl(targetUrl.href, {
        signal: sharedSignal,
        credentials: "same-origin",
        headers: { accept: "text/html" }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching HTML route ${targetUrl.href}`);
      }
      const finalUrl = new URL(res.url || targetUrl.href, baseOrigin);
      if (finalUrl.origin !== baseOrigin) {
        throw new Error(`Blocked cross-origin redirect to ${finalUrl.origin}`);
      }
      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!contentType.includes("text/html")) {
        throw new Error(`Expected text/html response, received '${contentType}'`);
      }
      const html = await res.text();
      if (html.length > MAX_HTML_BYTES) {
        throw new Error("HTML document exceeded size ceiling");
      }
      const record = { url: finalUrl.href, html };
      writeMemory(cacheKey, record, ttlMs);
      await writeCacheStorage(
        targetUrl.href,
        new Response(html, {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": res.headers.get("cache-control") ?? "public, max-age=60"
          }
        })
      );
      return record;
    });
  }

  async function preload(
    assets: readonly RouteAsset[],
    opts: { readonly signal?: AbortSignal } = {}
  ): Promise<void> {
    if (!assets.length || opts.signal?.aborted) return;

    for (const asset of assets) {
      const parsed = validateAsset(asset, baseOrigin, options.allowedOrigins);
      if (doc && asset.preload !== false) {
        if (parsed.origin !== baseOrigin) {
          injectHeadLink(doc, "preconnect:" + parsed.origin, {
            rel: "preconnect",
            href: parsed.origin,
            crossorigin: asset.crossOrigin ?? "anonymous"
          });
        }
        if (asset.kind === "script") {
          injectHeadLink(doc, "modulepreload:" + parsed.href, {
            rel: "modulepreload",
            href: parsed.href,
            crossorigin: asset.crossOrigin,
            integrity: asset.integrity
          });
        } else {
          const isWoff2Icon =
            asset.kind === "icon" && parsed.pathname.toLowerCase().endsWith(".woff2");
          const asAttr =
            asset.kind === "font" || isWoff2Icon
              ? "font"
              : asset.kind === "style"
                ? "style"
                : "image";
          injectHeadLink(doc, `preload:${asAttr}:${parsed.href}`, {
            rel: "preload",
            as: asAttr,
            href: parsed.href,
            type: asset.type ?? (isWoff2Icon ? "font/woff2" : undefined),
            crossorigin:
              asAttr === "font" ? (asset.crossOrigin ?? "anonymous") : asset.crossOrigin,
            integrity: asset.integrity,
            fetchpriority: asset.fetchPriority,
            imagesrcset: asset.imageSrcset,
            imagesizes: asset.imageSizes,
            media: asset.media
          });
        }
      }
    }
  }

  async function prepare(
    assets: readonly RouteAsset[],
    opts: { readonly signal?: AbortSignal; readonly timeoutMs?: number } = {}
  ): Promise<AssetPrepResult> {
    if (!assets.length) {
      return { readyCount: 0, timedOut: false, aborted: false };
    }
    if (opts.signal?.aborted) {
      return { readyCount: 0, timedOut: false, aborted: true };
    }

    await preload(assets, { signal: opts.signal });

    const tasks: Promise<boolean>[] = [];
    const win = doc?.defaultView;
    const ImageCtor =
      win && typeof (win as { Image?: typeof Image }).Image === "function"
        ? (win as { Image: typeof Image }).Image
        : typeof Image === "function"
          ? Image
          : null;

    for (const asset of assets) {
      const parsed = validateAsset(asset, baseOrigin, options.allowedOrigins);
      if ((asset.kind === "image" || asset.kind === "icon") && asset.decodeBeforeSwap && ImageCtor) {
        const key = "img:" + parsed.href;
        if (readMemory(key)) {
          tasks.push(Promise.resolve(true));
        } else {
          tasks.push(
            (async () => {
              const img = new ImageCtor();
              img.decoding = "async";
              if (parsed.origin !== baseOrigin || asset.crossOrigin) {
                img.crossOrigin = asset.crossOrigin ?? "anonymous";
              }
              if (asset.imageSrcset) img.srcset = asset.imageSrcset;
              if (asset.imageSizes) img.sizes = asset.imageSizes;
              img.src = parsed.href;
              if (typeof img.decode === "function") {
                await img.decode();
              } else if (!img.complete) {
                await new Promise<void>((resolve, reject) => {
                  img.addEventListener("load", () => resolve(), { once: true });
                  img.addEventListener("error", () => reject(new Error("Image load failed")), {
                    once: true
                  });
                });
              }
              writeMemory(key, img, defaultTtlMs);
              return true;
            })().catch(() => false)
          );
        }
      } else if (
        (asset.kind === "font" ||
          (asset.kind === "icon" && parsed.pathname.toLowerCase().endsWith(".woff2"))) &&
        asset.fontFamily &&
        doc?.fonts &&
        typeof doc.fonts.load === "function"
      ) {
        const descriptor = `${asset.fontStyle ?? "normal"} ${asset.fontWeight ?? "400"} 1em "${asset.fontFamily}"`;
        const key = "font:" + descriptor;
        if (readMemory(key)) {
          tasks.push(Promise.resolve(true));
        } else {
          tasks.push(
            doc.fonts
              .load(descriptor)
              .then(() => {
                writeMemory(key, true, defaultTtlMs);
                return true;
              })
              .catch(() => false)
          );
        }
      }
    }

    if (tasks.length === 0) {
      return { readyCount: 0, timedOut: false, aborted: false };
    }

    const timeoutMs = Math.max(0, opts.timeoutMs ?? 150);
    let timedOut = false;
    let aborted = false;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    let abortHandler: (() => void) | undefined;

    const raceList: Promise<boolean[] | "timeout" | "abort">[] = [Promise.all(tasks)];
    if (timeoutMs > 0) {
      raceList.push(
        new Promise<"timeout">((resolve) => {
          timerId = setTimeout(() => {
            timedOut = true;
            resolve("timeout");
          }, timeoutMs);
        })
      );
    }
    if (opts.signal) {
      raceList.push(
        new Promise<"abort">((resolve) => {
          abortHandler = () => {
            aborted = true;
            resolve("abort");
          };
          opts.signal!.addEventListener("abort", abortHandler, { once: true });
        })
      );
    }

    const settled = await Promise.race(raceList).finally(() => {
      if (timerId !== undefined) clearTimeout(timerId);
      if (abortHandler && opts.signal) {
        opts.signal.removeEventListener("abort", abortHandler);
      }
    });

    if (Array.isArray(settled)) {
      return {
        readyCount: settled.filter(Boolean).length,
        timedOut: false,
        aborted: false
      };
    }
    return { readyCount: 0, timedOut, aborted };
  }

  async function invalidate(url?: string): Promise<void> {
    if (!url) {
      memory.clear();
      memoryBytes = 0;
      if (useCacheStorage && typeof caches !== "undefined") {
        try {
          await caches.delete(cacheName);
        } catch {
          // Ignore unavailable Cache Storage
        }
      }
      return;
    }
    const target = new URL(url, baseOrigin).href;
    for (const prefix of ["json:", "html:", "img:"]) {
      const k = prefix + target;
      const entry = memory.get(k);
      if (entry) {
        memory.delete(k);
        memoryBytes = Math.max(0, memoryBytes - entry.bytes);
      }
    }
    if (useCacheStorage && typeof caches !== "undefined") {
      try {
        const box = await caches.open(cacheName);
        await box.delete(target);
      } catch {
        // Ignore unavailable Cache Storage
      }
    }
  }

  return {
    fetchJson,
    fetchHtml,
    preload,
    prepare,
    invalidate,
    getStats: () => ({
      memoryEntries: memory.size,
      memoryBytes,
      inFlight: inFlight.size,
      hits,
      misses
    })
  };
}

function safeJsonReviver(key: string, value: unknown): unknown {
  if (key === "__proto__" || key === "constructor" || key === "prototype") {
    return undefined;
  }
  return value;
}

export function createPrefetchQueue(options: PrefetchOptions): PrefetchQueue {
  const mode = options.mode ?? "intent";
  const dwellMs = Math.max(0, options.dwellMs ?? 65);
  const maxConcurrent = Math.max(1, options.maxConcurrent ?? 4);
  const doc = resolveDoc(options.doc);
  const origin = baseOriginFromDoc(doc);

  let attached = false;
  let activeNavigation = false;
  let running = 0;
  let observer: IntersectionObserver | null = null;
  let dwellTimer: ReturnType<typeof setTimeout> | undefined;

  const queued = new Map<string, { readonly href: string; readonly anchor: Element | null; readonly priority: number }>();
  const completed = new Set<string>();

  function isDisabledByNetwork(): boolean {
    const nav = doc?.defaultView?.navigator ?? (typeof navigator !== "undefined" ? navigator : undefined);
    const conn = (nav as { readonly connection?: NetworkInfo } | undefined)?.connection;
    if (!conn) return false;
    if (conn.saveData === true) return true;
    return conn.effectiveType === "2g" || conn.effectiveType === "slow-2g";
  }

  function pump(): void {
    if (activeNavigation || mode === "none" || isDisabledByNetwork()) return;
    while (running < maxConcurrent && queued.size > 0) {
      let bestKey: string | null = null;
      let bestPriority = -1;
      for (const [k, task] of queued) {
        if (task.priority > bestPriority) {
          bestPriority = task.priority;
          bestKey = k;
        }
      }
      if (!bestKey) break;
      const task = queued.get(bestKey)!;
      queued.delete(bestKey);
      if (completed.has(task.href)) continue;
      completed.add(task.href);
      running += 1;
      Promise.resolve(options.onPrefetch(task.href, task.anchor))
        .catch(() => {
          completed.delete(task.href);
        })
        .finally(() => {
          running -= 1;
          pump();
        });
    }
  }

  function enqueue(
    href: string,
    anchor: Element | null = null,
    priority: "intent" | "viewport" = "intent"
  ): void {
    if (mode === "none" || isDisabledByNetwork()) return;
    const safe = sanitizeRouteUrl(href, origin);
    if (!safe || completed.has(safe)) return;
    const weight = priority === "intent" ? 2 : 1;
    const existing = queued.get(safe);
    if (existing && existing.priority >= weight) return;
    queued.set(safe, { href: safe, anchor, priority: weight });
    pump();
  }

  function resolveLinkHref(anchor: Element): string | null {
    if (anchor.getAttribute("data-router") === "off") return null;
    if (anchor.hasAttribute("data-router-ignore") || anchor.hasAttribute("download")) return null;
    const linkMode = anchor.getAttribute("data-prefetch") as PrefetchMode | null;
    if (linkMode === "none") return null;
    const raw = anchor.getAttribute("href");
    if (!raw) return null;
    const safe = sanitizeRouteUrl(raw, origin);
    if (!safe) return null;
    if (options.shouldPrefetch && !options.shouldPrefetch(safe, anchor)) return null;
    return safe;
  }

  function onIntentEnter(event: Event): void {
    const target = event.target as { closest?: (s: string) => Element | null } | null;
    const anchor = target?.closest?.("a[href]");
    if (!anchor) return;
    const linkMode = (anchor.getAttribute("data-prefetch") as PrefetchMode | null) ?? mode;
    if (linkMode !== "intent") return;
    const safe = resolveLinkHref(anchor);
    if (!safe) return;

    if (dwellTimer !== undefined) clearTimeout(dwellTimer);
    if (dwellMs === 0) {
      enqueue(safe, anchor, "intent");
      return;
    }
    dwellTimer = setTimeout(() => {
      dwellTimer = undefined;
      enqueue(safe, anchor, "intent");
    }, dwellMs);
  }

  function onIntentLeave(): void {
    if (dwellTimer !== undefined) {
      clearTimeout(dwellTimer);
      dwellTimer = undefined;
    }
  }

  function observeViewportLinks(): void {
    if (!doc || mode !== "viewport") return;
    const IoCtor = doc.defaultView?.IntersectionObserver ?? (typeof IntersectionObserver === "function" ? IntersectionObserver : undefined);
    if (!IoCtor) return;
    observer = new IoCtor((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const safe = resolveLinkHref(entry.target);
        if (safe) enqueue(safe, entry.target, "viewport");
        observer?.unobserve(entry.target);
      }
    });
    for (const el of doc.querySelectorAll("a[href]")) {
      observer.observe(el);
    }
  }

  function attach(): void {
    if (attached || !doc || mode === "none") return;
    attached = true;
    doc.addEventListener("pointerenter", onIntentEnter, { capture: true, passive: true });
    doc.addEventListener("focusin", onIntentEnter, { capture: true, passive: true });
    doc.addEventListener("pointerleave", onIntentLeave, { capture: true, passive: true });
    doc.addEventListener("focusout", onIntentLeave, { capture: true, passive: true });
    if (mode === "viewport") {
      observeViewportLinks();
    } else if (mode === "render") {
      for (const el of doc.querySelectorAll("a[href]")) {
        const safe = resolveLinkHref(el);
        if (safe) enqueue(safe, el, "viewport");
      }
    }
  }

  function detach(): void {
    if (!attached || !doc) return;
    attached = false;
    onIntentLeave();
    doc.removeEventListener("pointerenter", onIntentEnter, { capture: true });
    doc.removeEventListener("focusin", onIntentEnter, { capture: true });
    doc.removeEventListener("pointerleave", onIntentLeave, { capture: true });
    doc.removeEventListener("focusout", onIntentLeave, { capture: true });
    observer?.disconnect();
    observer = null;
  }

  function setActiveNavigation(active: boolean): void {
    activeNavigation = active;
    if (!active) pump();
  }

  return {
    enqueue,
    setActiveNavigation,
    attach,
    detach,
    isDisabledByNetwork
  };
}

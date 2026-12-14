import {
  createAssetCache,
  createPrefetchQueue,
  type AssetCache,
  type AssetCacheOptions,
  type AssetManifest,
  type PrefetchMode,
  type RouteAsset
} from "./assets.ts";
import {
  createHistoryDriver,
  type HistoryDirection,
  type HistoryHandle,
  type NavigationIntent
} from "./history.ts";
import {
  runTransitionPipeline,
  type AnimationOutcome,
  type RedirectDirective,
  type TransitionContext,
  type TransitionHook,
  type TransitionHookName,
  type TransitionHooks,
  type TransitionOutcome,
  type TransitionPhase
} from "./transitions.ts";
import {
  compileTrie,
  matchRoute,
  type RouteMatch,
  type RouteParamMap,
  type RouteRecord,
  type RouteTrie
} from "./trie.ts";
import {
  buildHref,
  normalizeBasePath,
  normalizePathname,
  parseLocation,
  sanitizeRouteUrl,
  stripBasePath,
  type HrefOptions,
  type QueryValueInput,
  type RouteLocation,
  type TrailingMode
} from "./url.ts";

export type {
  AssetCache,
  AssetCacheOptions,
  AssetKind,
  AssetManifest,
  AssetPriority,
  AssetStats,
  PrefetchMode,
  PrefetchOptions,
  PrefetchQueue,
  RouteAsset
} from "./assets.ts";
export type {
  HistoryBlockEvent,
  HistoryDirection,
  HistoryEntry,
  HistoryGuard,
  HistoryHandle,
  HistorySnapshot
} from "./history.ts";
export type {
  AnimationOutcome,
  RedirectDirective,
  TransitionContext,
  TransitionHook,
  TransitionHookName,
  TransitionHooks,
  TransitionOutcome,
  TransitionPhase,
  TransitionResult
} from "./transitions.ts";
export type {
  RouteLoadArgs,
  RouteMatch,
  RouteMeta,
  RouteNode,
  RouteParamMap,
  RouteRecord,
  RouteTrie
} from "./trie.ts";
export type {
  HrefOptions,
  QueryValueInput,
  RouteLocation,
  TrailingMode
} from "./url.ts";

export {
  buildHref,
  compileTrie,
  matchRoute,
  normalizePathname,
  parseLocation,
  sanitizeRouteUrl
};

export interface NavigateOptions {
  readonly replace?: boolean;
  readonly state?: unknown;
  readonly transition?: string | false;
  readonly scroll?: boolean;
  readonly shallow?: boolean;
  readonly trigger?: Element | null;
}

export interface NavigationResult {
  readonly outcome: TransitionOutcome;
  readonly animationOutcome: AnimationOutcome;
  readonly location: RouteLocation;
  readonly match: RouteMatch | null;
  readonly data: unknown;
  readonly error?: unknown;
  readonly redirect?: RedirectDirective;
  readonly durationMs: number;
}

export interface RouterSnapshot {
  readonly location: RouteLocation;
  readonly match: RouteMatch | null;
  readonly status: TransitionPhase;
  readonly pendingLocation: RouteLocation | null;
  readonly data: unknown;
  readonly error: unknown;
  readonly errorLocation: RouteLocation | null;
  readonly errorMatch: RouteMatch | null;
  readonly notFound: boolean;
  readonly navigationId: number;
}

export interface RouterAdapter {
  loadRoute?(
    url: string,
    signal: AbortSignal,
    assetCache: AssetCache
  ): Promise<unknown>;
  prepareExtra?(ctx: TransitionContext): Promise<void> | void;
  commitDom?(
    payload: unknown,
    ctx: { readonly location: RouteLocation; readonly match: RouteMatch | null },
    navigationId?: number
  ): void;
  cleanupAfterAnimation?(ctx: TransitionContext): void;
}

export interface RouterCommit {
  readonly snapshot: RouterSnapshot;
  readonly commit: () => void;
}

export interface RouterOptions extends TransitionHooks {
  readonly routes?: readonly RouteRecord[];
  readonly basePath?: string;
  readonly initialUrl?: string;
  readonly initialData?: unknown;
  readonly trailingSlash?: TrailingMode;
  readonly prefetch?: PrefetchMode;
  readonly dwellMs?: number;
  readonly preAnimationTimeoutMs?: number;
  readonly loadingDelayMs?: number;
  readonly scrollRestoration?: "auto" | "manual";
  readonly focusTarget?: string | ((ctx: TransitionContext) => Element | null);
  readonly rootSelector?: string;
  readonly unmatched?: "not-found" | "passthrough";
  readonly notFoundComponent?: unknown;
  readonly assetManifest?: AssetManifest;
  readonly assetCache?: AssetCache | AssetCacheOptions;
  readonly allowedAssetOrigins?: readonly string[];
  readonly win?: Window;
  readonly doc?: Document;
  readonly adapter?: RouterAdapter;
}

export interface RouterEngine {
  readonly history: HistoryHandle;
  readonly assetCache: AssetCache;
  readonly trie: RouteTrie;
  readonly basePath: string;
  readonly notFoundComponent: unknown;
  start(): () => void;
  stop(): void;
  navigate(to: string, options?: NavigateOptions): Promise<NavigationResult>;
  push(to: string, options?: NavigateOptions): Promise<NavigationResult>;
  replace(to: string, options?: NavigateOptions): Promise<NavigationResult>;
  reload(options?: { readonly transition?: string | false }): Promise<NavigationResult>;
  prefetch(to: string, options?: { readonly signal?: AbortSignal }): Promise<void>;
  cancel(): void;
  resolve(to: string): RouteMatch | null;
  buildHref(
    pattern: string,
    params?: Readonly<Record<string, string | number | readonly string[] | undefined>>,
    query?: Readonly<Record<string, QueryValueInput>>,
    options?: HrefOptions
  ): string;
  isActive(to: string, options?: { readonly exact?: boolean }): boolean;
  getSnapshot(): RouterSnapshot;
  subscribe(listener: () => void): () => void;
  setCommitHandler(handler: ((commit: RouterCommit) => void) | null): void;
  addCommitHandler(handler: (commit: RouterCommit) => void): () => void;
  updateRoutes(routes: readonly RouteRecord[]): void;
  onRouteTransitionStart(hook: TransitionHook): () => void;
  onPreAnimationTransitionStart(hook: TransitionHook): () => void;
  onPreAnimationTransitionEnd(hook: TransitionHook): () => void;
  onTransitionAnimationStart(hook: TransitionHook): () => void;
  onTransitionAnimationEnd(hook: TransitionHook): () => void;
  onRouteTransitionEnd(hook: TransitionHook): () => void;
}

const ACTIVE_ROUTER_SYM = Symbol.for("@susanbdev/active-router");
const MAX_REDIRECTS = 8;
const MAX_SCROLL_POSITIONS = 128;

export function getActiveBrowserRouter(): RouterEngine | null {
  if (typeof window === "undefined") return null;
  return (globalThis as Record<symbol, RouterEngine | undefined>)[ACTIVE_ROUTER_SYM] ?? null;
}

export function setActiveBrowserRouter(router: RouterEngine | null): void {
  if (typeof window === "undefined") return;
  const host = globalThis as Record<symbol, RouterEngine | undefined>;
  if (router) {
    host[ACTIVE_ROUTER_SYM] = router;
  } else {
    delete host[ACTIVE_ROUTER_SYM];
  }
}

function isAssetCacheInstance(
  candidate: AssetCache | AssetCacheOptions | undefined
): candidate is AssetCache {
  return Boolean(
    candidate &&
      typeof (candidate as AssetCache).fetchJson === "function" &&
      typeof (candidate as AssetCache).prepare === "function"
  );
}

export function createRouter(options: RouterOptions = {}): RouterEngine {
  const win =
    options.win ??
    options.doc?.defaultView ??
    (typeof window !== "undefined" ? window : undefined);
  const doc = options.doc ?? win?.document ?? (typeof document !== "undefined" ? document : undefined);
  const basePath = normalizeBasePath(options.basePath);
  const trailingSlash: TrailingMode = options.trailingSlash ?? "never";
  const preAnimationTimeoutMs = options.preAnimationTimeoutMs ?? 150;
  const loadingDelayMs = options.loadingDelayMs ?? 80;
  const scrollRestoration = options.scrollRestoration ?? "auto";
  const rootSelector = options.rootSelector ?? "[data-router-outlet], main";

  let trie = compileTrie(options.routes ?? []);
  const hasNotFoundFallback = Boolean(options.notFoundComponent || options.unmatched === "not-found");
  const unmatchedMode = options.unmatched ?? (hasNotFoundFallback ? "not-found" : "passthrough");

  const assetCache = isAssetCacheInstance(options.assetCache)
    ? options.assetCache
    : createAssetCache({
        ...(options.assetCache ?? {}),
        doc,
        allowedOrigins:
          options.allowedAssetOrigins ?? options.assetCache?.allowedOrigins ?? []
      });

  const scrollPositions = new Map<string, { readonly x: number; readonly y: number }>();
  const listeners = new Set<() => void>();
  const hookRegistries: Record<TransitionHookName, Set<TransitionHook>> = {
    onRouteTransitionStart: new Set(),
    onPreAnimationTransitionStart: new Set(),
    onPreAnimationTransitionEnd: new Set(),
    onTransitionAnimationStart: new Set(),
    onTransitionAnimationEnd: new Set(),
    onRouteTransitionEnd: new Set()
  };

  let legacyCommitHandler: ((commit: RouterCommit) => void) | null = null;
  const commitHandlers = new Set<(commit: RouterCommit) => void>();
  let activeNavController: AbortController | null = null;
  let activeNavCommitted = false;
  let navSeq = 0;
  let savedScrollRestoration: "auto" | "manual" | null = null;

  function emitCommit(nextSnap: RouterSnapshot): void {
    const handlers = [
      ...(legacyCommitHandler ? [legacyCommitHandler] : []),
      ...commitHandlers
    ];
    if (handlers.length === 0) {
      notify();
      return;
    }
    let notified = false;
    const commitOnce = () => {
      if (notified) return;
      notified = true;
      notify();
    };
    for (const handler of handlers) {
      handler({ snapshot: nextSnap, commit: commitOnce });
    }
    if (!notified) {
      commitOnce();
    }
  }

  function getOrigin(): string {
    if (win?.location?.origin && win.location.origin !== "null") {
      return win.location.origin;
    }
    return "https://router.local";
  }

  function resolveMatchForUrl(safeUrl: string): RouteMatch | null {
    const parsed = parseLocation(safeUrl, {
      basePath,
      baseOrigin: getOrigin(),
      trailingSlash,
      requireBasePath: Boolean(basePath)
    });
    return matchRoute(trie, parsed.pathname);
  }

  function collectRouteAssets(match: RouteMatch | null): RouteAsset[] {
    const out: RouteAsset[] = [];
    if (match?.route.assets) {
      for (const item of match.route.assets) {
        if (item && typeof item === "object" && "url" in item) {
          out.push(item as RouteAsset);
        }
      }
    }
    if (match && options.assetManifest) {
      const manifestAssets =
        options.assetManifest.routes[match.pattern] ??
        options.assetManifest.routes[match.pathname];
      if (manifestAssets) {
        out.push(...manifestAssets);
      }
    }
    return out;
  }

  function routeModuleHooks(route: RouteRecord | undefined): TransitionHooks {
    if (!route) return {};
    return {
      onRouteTransitionStart:
        typeof route.onRouteTransitionStart === "function"
          ? (route.onRouteTransitionStart as TransitionHook)
          : undefined,
      onPreAnimationTransitionStart:
        typeof route.onPreAnimationTransitionStart === "function"
          ? (route.onPreAnimationTransitionStart as TransitionHook)
          : undefined,
      onPreAnimationTransitionEnd:
        typeof route.onPreAnimationTransitionEnd === "function"
          ? (route.onPreAnimationTransitionEnd as TransitionHook)
          : undefined,
      onTransitionAnimationStart:
        typeof route.onTransitionAnimationStart === "function"
          ? (route.onTransitionAnimationStart as TransitionHook)
          : undefined,
      onTransitionAnimationEnd:
        typeof route.onTransitionAnimationEnd === "function"
          ? (route.onTransitionAnimationEnd as TransitionHook)
          : undefined,
      onRouteTransitionEnd:
        typeof route.onRouteTransitionEnd === "function"
          ? (route.onRouteTransitionEnd as TransitionHook)
          : undefined
    };
  }

  function hookSnapshotRegistries(match: RouteMatch | null): TransitionHooks[] {
    const imperative: TransitionHooks = {
      onRouteTransitionStart: hookRegistries.onRouteTransitionStart.size
        ? async (ctx) => {
            for (const fn of [...hookRegistries.onRouteTransitionStart]) {
              if (ctx.signal.aborted) break;
              await fn(ctx);
            }
          }
        : undefined,
      onPreAnimationTransitionStart: hookRegistries.onPreAnimationTransitionStart.size
        ? async (ctx) => {
            for (const fn of [...hookRegistries.onPreAnimationTransitionStart]) {
              if (ctx.signal.aborted) break;
              await fn(ctx);
            }
          }
        : undefined,
      onPreAnimationTransitionEnd: hookRegistries.onPreAnimationTransitionEnd.size
        ? async (ctx) => {
            for (const fn of [...hookRegistries.onPreAnimationTransitionEnd]) await fn(ctx);
          }
        : undefined,
      onTransitionAnimationStart: hookRegistries.onTransitionAnimationStart.size
        ? async (ctx) => {
            for (const fn of [...hookRegistries.onTransitionAnimationStart]) await fn(ctx);
          }
        : undefined,
      onTransitionAnimationEnd: hookRegistries.onTransitionAnimationEnd.size
        ? async (ctx) => {
            for (const fn of [...hookRegistries.onTransitionAnimationEnd]) await fn(ctx);
          }
        : undefined,
      onRouteTransitionEnd: hookRegistries.onRouteTransitionEnd.size
        ? async (ctx) => {
            for (const fn of [...hookRegistries.onRouteTransitionEnd]) await fn(ctx);
          }
        : undefined
    };

    return [
      imperative,
      {
        onRouteTransitionStart: options.onRouteTransitionStart,
        onPreAnimationTransitionStart: options.onPreAnimationTransitionStart,
        onPreAnimationTransitionEnd: options.onPreAnimationTransitionEnd,
        onTransitionAnimationStart: options.onTransitionAnimationStart,
        onTransitionAnimationEnd: options.onTransitionAnimationEnd,
        onRouteTransitionEnd: options.onRouteTransitionEnd
      },
      routeModuleHooks(match?.route)
    ];
  }

  function saveScrollForKey(key: string): void {
    if (!win || typeof win.scrollX !== "number") return;
    if (scrollPositions.has(key)) scrollPositions.delete(key);
    scrollPositions.set(key, { x: win.scrollX, y: win.scrollY });
    while (scrollPositions.size > MAX_SCROLL_POSITIONS) {
      const oldest = scrollPositions.keys().next().value;
      if (oldest === undefined) break;
      scrollPositions.delete(oldest);
    }
  }

  function resolveRootElement(): Element | null {
    if (!doc || typeof doc.querySelector !== "function") return null;
    try {
      return doc.querySelector(rootSelector);
    } catch {
      return null;
    }
  }

  function restoreScrollAndFocus(
    ctx: TransitionContext,
    scrollOpt: boolean | undefined,
    targetLocation: RouteLocation = ctx.to
  ): void {
    if (!doc) return;
    if (ctx.match?.meta.title) {
      doc.title = ctx.match.meta.title;
    }
    if (!win) return;
    if (scrollOpt !== false && scrollRestoration === "auto") {
      if (ctx.direction === "back" || ctx.direction === "forward") {
        const saved = scrollPositions.get(targetLocation.key);
        if (saved && typeof win.scrollTo === "function") {
          win.scrollTo(saved.x, saved.y);
        }
      } else if (targetLocation.hash && typeof doc.getElementById === "function") {
        let targetId = targetLocation.hash.slice(1);
        try {
          targetId = decodeURIComponent(targetId);
        } catch {
          // Keep raw id fallback
        }
        const anchorTarget = doc.getElementById(targetId);
        if (anchorTarget && typeof anchorTarget.scrollIntoView === "function") {
          anchorTarget.scrollIntoView();
        } else {
          win.scrollTo?.(0, 0);
        }
      } else {
        win.scrollTo?.(0, 0);
      }
    }

    if (scrollOpt !== false && ctx.direction !== "replace") {
      let target: Element | null = null;
      if (typeof options.focusTarget === "function") {
        target = options.focusTarget(ctx);
      } else if (typeof doc.querySelector === "function") {
        target = doc.querySelector(options.focusTarget ?? "main, [data-router-focus], h1");
      }
      if (target && typeof (target as HTMLElement).focus === "function") {
        if (!target.hasAttribute("tabindex")) {
          target.setAttribute("tabindex", "-1");
        }
        try {
          (target as HTMLElement).focus({ preventScroll: true });
        } catch {
          // Ignore focus failures in synthetic DOM
        }
      }
    }
  }

  const historyDriver = createHistoryDriver({
    initialUrl: options.initialUrl,
    basePath,
    win,
    shouldIntercept(url, info) {
      if (info.hashOnly) return false;
      if (basePath && stripBasePath(new URL(url, getOrigin()).pathname, basePath) === null) {
        return false;
      }
      if (unmatchedMode === "passthrough" && !options.adapter) {
        return resolveMatchForUrl(url) !== null;
      }
      return true;
    },
    async onDispatch(intent) {
      await dispatchIntent(intent, 0);
    }
  });

  const initialCurrent = historyDriver.getSnapshot().current;
  const initialLocation = parseLocation(initialCurrent.url, {
    basePath,
    baseOrigin: getOrigin(),
    state: initialCurrent.state,
    key: initialCurrent.key,
    trailingSlash
  });
  const initialMatch = matchRoute(trie, initialLocation.pathname);

  let snapshot: RouterSnapshot = Object.freeze({
    location: initialLocation,
    match: initialMatch,
    status: "idle",
    pendingLocation: null,
    data: options.initialData ?? null,
    error: null,
    errorLocation: null,
    errorMatch: null,
    notFound: initialMatch === null && unmatchedMode === "not-found",
    navigationId: 0
  });

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function updateSnapshot(next: RouterSnapshot): void {
    snapshot = Object.freeze(next);
    notify();
  }

  const prefetchQueue = createPrefetchQueue({
    mode: options.prefetch ?? "intent",
    dwellMs: options.dwellMs,
    doc,
    shouldPrefetch(href) {
      if (basePath && stripBasePath(href, basePath) === null) {
        return false;
      }
      if (unmatchedMode === "passthrough" && !options.adapter) {
        return resolveMatchForUrl(href) !== null;
      }
      return true;
    },
    async onPrefetch(href, _anchor, signal) {
      await prefetch(href, { signal });
    }
  });

  async function runRouteLoader(
    match: RouteMatch | null,
    toLocation: RouteLocation,
    signal: AbortSignal
  ): Promise<unknown> {
    if (options.adapter?.loadRoute) {
      return options.adapter.loadRoute(toLocation.href, signal, assetCache);
    }
    if (!match?.route.load) return null;
    return match.route.load({
      params: match.params,
      location: toLocation,
      signal,
      fetchJson: <T = unknown>(url: string, init?: RequestInit) => {
        if (init && init.method && init.method.toUpperCase() !== "GET") {
          throw new Error("Route load fetchJson permits GET requests only");
        }
        return assetCache.fetchJson<T>(url, { signal });
      }
    });
  }

  async function dispatchIntent(
    intent: NavigationIntent,
    redirectDepth: number
  ): Promise<NavigationResult> {
    navSeq += 1;
    const navId = navSeq;
    const isCurrent = () => navId === navSeq;

    if (activeNavController) {
      activeNavController.abort("superseded");
      activeNavCommitted = false;
    }

    if (redirectDepth > MAX_REDIRECTS) {
      activeNavController = null;
      activeNavCommitted = false;
      prefetchQueue.setActiveNavigation(false);
      const err = new Error("Exceeded maximum redirect depth");
      if (isCurrent()) {
        updateSnapshot({
          ...snapshot,
          status: "idle",
          pendingLocation: null,
          error: err,
          errorLocation: null,
          errorMatch: null
        });
      }
      return {
        outcome: "error",
        animationOutcome: "skipped",
        location: snapshot.location,
        match: snapshot.match,
        data: snapshot.data,
        error: err,
        durationMs: 0
      };
    }

    const controller = new AbortController();
    activeNavController = controller;
    activeNavCommitted = false;

    let externalAbortCleanup: (() => void) | undefined;
    if (intent.signal) {
      if (intent.signal.aborted) {
        controller.abort("superseded");
      } else {
        const onExternalAbort = () => controller.abort("superseded");
        intent.signal.addEventListener("abort", onExternalAbort, { once: true });
        externalAbortCleanup = () => intent.signal!.removeEventListener("abort", onExternalAbort);
      }
    }

    const releaseController = () => {
      externalAbortCleanup?.();
      externalAbortCleanup = undefined;
      if (activeNavController === controller) {
        activeNavController = null;
        activeNavCommitted = false;
        prefetchQueue.setActiveNavigation(false);
      }
    };

    const origin = getOrigin();
    try {
      const safeUrl = sanitizeRouteUrl(intent.url, origin, snapshot.location.href);
      if (!safeUrl) {
        throw new Error(`Invalid or unsafe navigation target: ${intent.url}`);
      }
      if (basePath && stripBasePath(safeUrl, basePath) === null) {
        throw new Error(`Navigation target '${safeUrl}' is outside basePath '${basePath}'`);
      }

      const fromLocation = snapshot.location;
      saveScrollForKey(fromLocation.key);

      if (intent.urlCommitted) {
        let allowed = true;
        if (intent.pendingGuards !== undefined) {
          if (intent.pendingGuards.length > 0) {
            allowed = await historyDriver.awaitPendingGuards(intent.pendingGuards);
          }
        } else if (historyDriver.hasAsyncGuards()) {
          allowed = await historyDriver.evaluateAsyncGuards({
            from: intent.previousEntry,
            to: safeUrl,
            direction: intent.direction,
            canPrevent: true
          });
        }
        if (!isCurrent()) {
          return {
            outcome: "superseded",
            animationOutcome: "skipped",
            location: snapshot.location,
            match: snapshot.match,
            data: snapshot.data,
            durationMs: 0
          };
        }
        if (!allowed) {
          historyDriver.syncFromExternalRollback(intent.previousEntry);
          return {
            outcome: "cancelled",
            animationOutcome: "skipped",
            location: snapshot.location,
            match: snapshot.match,
            data: snapshot.data,
            durationMs: 0
          };
        }
      } else if (intent.pendingGuards && intent.pendingGuards.length > 0) {
        const allowed = await historyDriver.awaitPendingGuards(intent.pendingGuards);
        if (!isCurrent()) {
          return {
            outcome: "superseded",
            animationOutcome: "skipped",
            location: snapshot.location,
            match: snapshot.match,
            data: snapshot.data,
            durationMs: 0
          };
        }
        if (!allowed) {
          return {
            outcome: "cancelled",
            animationOutcome: "skipped",
            location: snapshot.location,
            match: snapshot.match,
            data: snapshot.data,
            durationMs: 0
          };
        }
      }

      const toLocation = parseLocation(safeUrl, {
        basePath,
        baseOrigin: origin,
        state: intent.state,
        key: intent.targetKey ?? fromLocation.key,
        trailingSlash,
        requireBasePath: Boolean(basePath)
      });
      const nextMatch = matchRoute(trie, toLocation.pathname);

      prefetchQueue.setActiveNavigation(true);
      updateSnapshot({
        ...snapshot,
        status: "loading",
        pendingLocation: toLocation
      });

      let didCommit = false;
      const transitionResult = await runTransitionPipeline({
        navigationId: navId,
        from: fromLocation,
        to: toLocation,
        match: nextMatch,
        direction: intent.direction,
        transition: intent.transition,
        controller,
        trigger: intent.sourceElement ?? null,
        root: resolveRootElement(),
        doc,
        assetCache,
        assets: collectRouteAssets(nextMatch),
        preAnimationTimeoutMs,
        loadingDelayMs,
        hookRegistries: hookSnapshotRegistries(nextMatch),
        onPhaseChange(phase) {
          if (isCurrent()) {
            updateSnapshot({
              ...snapshot,
              status: phase,
              pendingLocation: phase === "idle" ? null : toLocation
            });
          }
        },
        loadRoute(signal) {
          return runRouteLoader(nextMatch, toLocation, signal);
        },
        prepareExtra(ctx) {
          return options.adapter?.prepareExtra?.(ctx);
        },
        commitSync(loadedData, ctx) {
          if (!isCurrent() || controller.signal.aborted) return;
          didCommit = true;
          activeNavCommitted = true;
          let committedEntry = intent.previousEntry;
          if (!intent.urlCommitted) {
            committedEntry = historyDriver.commitUrl({
              url: safeUrl,
              replace: intent.replace,
              state: intent.state,
              direction: intent.direction
            });
          } else {
            committedEntry = historyDriver.getSnapshot().current;
          }
          const committedLocation = parseLocation(committedEntry.url, {
            basePath,
            baseOrigin: origin,
            state: committedEntry.state,
            key: committedEntry.key,
            trailingSlash
          });
          const nextSnap: RouterSnapshot = Object.freeze({
            location: committedLocation,
            match: nextMatch,
            status: snapshot.status,
            pendingLocation: null,
            data: loadedData ?? null,
            error: null,
            errorLocation: null,
            errorMatch: null,
            notFound: nextMatch === null && unmatchedMode === "not-found",
            navigationId: navId
          });
          snapshot = nextSnap;
          options.adapter?.commitDom?.(
            loadedData,
            {
              location: committedLocation,
              match: nextMatch
            },
            navId
          );
          emitCommit(nextSnap);
          restoreScrollAndFocus(ctx, intent.scroll, committedLocation);
          prefetchQueue.rescan();
        },
        finalizeVisuals(ctx) {
          options.adapter?.cleanupAfterAnimation?.(ctx);
        }
      });

      releaseController();

      if (!isCurrent()) {
        return {
          outcome: transitionResult.outcome,
          animationOutcome: transitionResult.animationOutcome,
          location: snapshot.location,
          match: snapshot.match,
          data: transitionResult.data,
          error: transitionResult.error,
          redirect: transitionResult.redirect,
          durationMs: transitionResult.durationMs
        };
      }

      if (transitionResult.outcome === "redirected" && transitionResult.redirect) {
        if (!didCommit && intent.urlCommitted) {
          historyDriver.syncFromExternalRollback(intent.previousEntry);
        }
        const nextSafe = sanitizeRouteUrl(
          transitionResult.redirect.url,
          origin,
          toLocation.href
        );
        if (!nextSafe) {
          throw new Error(`Unsafe redirect target: ${transitionResult.redirect.url}`);
        }
        return dispatchIntent(
          {
            url: nextSafe,
            direction: "replace",
            replace: transitionResult.redirect.replace,
            state: intent.state,
            transition: intent.transition,
            scroll: intent.scroll,
            sourceElement: intent.sourceElement,
            urlCommitted: false,
            previousEntry: historyDriver.getSnapshot().current,
            pendingGuards: []
          },
          redirectDepth + 1
        );
      }

      if (
        (transitionResult.outcome === "cancelled" || transitionResult.outcome === "error") &&
        !didCommit &&
        intent.urlCommitted
      ) {
        historyDriver.syncFromExternalRollback(intent.previousEntry);
      }

      if (transitionResult.outcome === "error") {
        updateSnapshot({
          ...snapshot,
          status: "idle",
          pendingLocation: null,
          error: transitionResult.error,
          errorLocation: didCommit ? null : toLocation,
          errorMatch: didCommit ? null : nextMatch
        });
      }

      return {
        outcome: transitionResult.outcome,
        animationOutcome: transitionResult.animationOutcome,
        location: snapshot.location,
        match: snapshot.match,
        data: transitionResult.data,
        error: transitionResult.error,
        redirect: transitionResult.redirect,
        durationMs: transitionResult.durationMs
      };
    } finally {
      releaseController();
    }
  }

  function toGuardTargetUrl(safeUrl: string, origin: string): string {
    if (!basePath) return safeUrl;
    const parsed = new URL(safeUrl, origin);
    const stripped = stripBasePath(parsed.pathname, basePath);
    if (stripped === null) return safeUrl;
    return stripped + parsed.search + parsed.hash;
  }

  async function navigate(
    to: string,
    opts: NavigateOptions = {}
  ): Promise<NavigationResult> {
    const origin = getOrigin();
    const safeUrl = sanitizeRouteUrl(to, origin, snapshot.location.href);
    if (!safeUrl) {
      throw new Error(`Invalid or unsafe navigation URL: ${to}`);
    }
    if (basePath && stripBasePath(safeUrl, basePath) === null) {
      throw new Error(`Route URL '${safeUrl}' is outside basePath '${basePath}'`);
    }

    const currentEntry = historyDriver.getSnapshot().current;
    const navDir: HistoryDirection = opts.replace ? "replace" : "push";
    const blockEvent = {
      from: currentEntry,
      to: toGuardTargetUrl(safeUrl, origin),
      direction: navDir,
      canPrevent: true
    };
    const guardEval = historyDriver.evaluateSyncGuardsDetailed(blockEvent);
    if (guardEval.blocked) {
      return {
        outcome: "cancelled",
        animationOutcome: "skipped",
        location: snapshot.location,
        match: snapshot.match,
        data: snapshot.data,
        durationMs: 0
      };
    }

    if (opts.shallow) {
      navSeq += 1;
      const navId = navSeq;
      if (activeNavController) {
        activeNavController.abort("superseded");
        activeNavController = null;
        activeNavCommitted = false;
        prefetchQueue.setActiveNavigation(false);
      }

      if (guardEval.pending.length > 0) {
        const guardAllowed = await historyDriver.awaitPendingGuards(guardEval.pending);
        if (navId !== navSeq) {
          return {
            outcome: "superseded",
            animationOutcome: "skipped",
            location: snapshot.location,
            match: snapshot.match,
            data: snapshot.data,
            durationMs: 0
          };
        }
        if (!guardAllowed) {
          return {
            outcome: "cancelled",
            animationOutcome: "skipped",
            location: snapshot.location,
            match: snapshot.match,
            data: snapshot.data,
            durationMs: 0
          };
        }
      }

      const entry = historyDriver.commitUrl({
        url: safeUrl,
        replace: opts.replace ?? false,
        state: opts.state ?? null,
        direction: navDir
      });
      const nextLoc = parseLocation(entry.url, {
        basePath,
        baseOrigin: origin,
        state: entry.state,
        key: entry.key,
        trailingSlash
      });
      const nextMatch = matchRoute(trie, nextLoc.pathname);
      const preservedData =
        nextLoc.pathname === snapshot.location.pathname ? snapshot.data : null;
      const nextSnap: RouterSnapshot = Object.freeze({
        location: nextLoc,
        match: nextMatch,
        status: "idle",
        pendingLocation: null,
        data: preservedData,
        error: null,
        errorLocation: null,
        errorMatch: null,
        notFound: nextMatch === null && unmatchedMode === "not-found",
        navigationId: navId
      });
      snapshot = nextSnap;
      emitCommit(nextSnap);
      prefetchQueue.rescan();
      return {
        outcome: "completed",
        animationOutcome: "skipped",
        location: nextLoc,
        match: nextMatch,
        data: preservedData,
        durationMs: 0
      };
    }

    return dispatchIntent(
      {
        url: safeUrl,
        direction: navDir,
        replace: opts.replace ?? false,
        state: opts.state ?? null,
        transition: opts.transition === false ? "none" : opts.transition,
        scroll: opts.scroll,
        sourceElement: opts.trigger ?? null,
        urlCommitted: false,
        previousEntry: currentEntry,
        pendingGuards: guardEval.pending
      },
      0
    );
  }

  async function prefetch(
    to: string,
    opts: { readonly signal?: AbortSignal } = {}
  ): Promise<void> {
    const origin = getOrigin();
    const safeUrl = sanitizeRouteUrl(to, origin, snapshot.location.href);
    if (!safeUrl) return;
    if (basePath && stripBasePath(safeUrl, basePath) === null) return;
    const loc = parseLocation(safeUrl, {
      basePath,
      baseOrigin: origin,
      trailingSlash,
      requireBasePath: Boolean(basePath)
    });
    const match = matchRoute(trie, loc.pathname);
    const assets = collectRouteAssets(match);
    if (assets.length > 0) {
      await assetCache.preload(assets, { signal: opts.signal }).catch(() => undefined);
    }
    if (match?.route.load && !opts.signal?.aborted) {
      const controller = new AbortController();
      if (opts.signal) {
        opts.signal.addEventListener("abort", () => controller.abort("prefetch-aborted"), {
          once: true
        });
      }
      await runRouteLoader(match, loc, controller.signal).catch(() => undefined);
    } else if (options.adapter?.loadRoute && !opts.signal?.aborted) {
      const controller = new AbortController();
      if (opts.signal) {
        opts.signal.addEventListener("abort", () => controller.abort("prefetch-aborted"), {
          once: true
        });
      }
      await options.adapter.loadRoute(loc.href, controller.signal, assetCache).catch(() => undefined);
    }
  }

  function registerHook(
    name: TransitionHookName,
    hook: TransitionHook
  ): () => void {
    const set = hookRegistries[name];
    set.add(hook);
    return () => {
      set.delete(hook);
    };
  }

  function resolve(to: string): RouteMatch | null {
    const safe = sanitizeRouteUrl(to, getOrigin(), snapshot.location.href);
    if (!safe) return null;
    if (basePath && stripBasePath(safe, basePath) === null) return null;
    return resolveMatchForUrl(safe);
  }

  function isActive(to: string, opts?: { readonly exact?: boolean }): boolean {
    const origin = getOrigin();
    const safe = sanitizeRouteUrl(to, origin, snapshot.location.href);
    if (!safe) return false;
    if (basePath && stripBasePath(safe, basePath) === null) return false;
    const target = parseLocation(safe, {
      basePath,
      baseOrigin: origin,
      trailingSlash,
      requireBasePath: Boolean(basePath)
    });
    const currentPath = snapshot.location.pathname;
    if (opts?.exact) {
      return currentPath === target.pathname;
    }
    if (target.pathname === "/") return currentPath === "/";
    return (
      currentPath === target.pathname ||
      currentPath.startsWith(target.pathname + "/")
    );
  }

  let routerRef: RouterEngine;

  function start(): () => void {
    if (win) {
      setActiveBrowserRouter(routerRef);
      if (
        scrollRestoration === "auto" &&
        win.history &&
        "scrollRestoration" in win.history
      ) {
        try {
          if (savedScrollRestoration === null) {
            savedScrollRestoration = win.history.scrollRestoration;
          }
          win.history.scrollRestoration = "manual";
        } catch {
          // Ignore restricted history property writes
        }
      }
    }
    historyDriver.start();
    prefetchQueue.attach();
    return () => stop();
  }

  function stop(): void {
    navSeq += 1;
    activeNavController?.abort("stopped");
    activeNavController = null;
    activeNavCommitted = false;
    prefetchQueue.detach();
    historyDriver.stop();
    if (
      win &&
      savedScrollRestoration !== null &&
      win.history &&
      "scrollRestoration" in win.history
    ) {
      try {
        win.history.scrollRestoration = savedScrollRestoration;
      } catch {
        // Ignore restricted history property writes
      }
      savedScrollRestoration = null;
    }
    if (win && getActiveBrowserRouter() === routerRef) {
      setActiveBrowserRouter(null);
    }
  }

  routerRef = {
    history: historyDriver,
    assetCache,
    get trie() {
      return trie;
    },
    basePath,
    notFoundComponent: options.notFoundComponent ?? null,
    start,
    stop,
    navigate,
    push: (to, opts) => navigate(to, { ...opts, replace: false }),
    replace: (to, opts) => navigate(to, { ...opts, replace: true }),
    reload(opts) {
      const currentEntry = historyDriver.getSnapshot().current;
      const guardEval = historyDriver.evaluateSyncGuardsDetailed({
        from: currentEntry,
        to: currentEntry.url,
        direction: "reload",
        canPrevent: true
      });
      if (guardEval.blocked) {
        return Promise.resolve({
          outcome: "cancelled",
          animationOutcome: "skipped",
          location: snapshot.location,
          match: snapshot.match,
          data: snapshot.data,
          durationMs: 0
        });
      }
      return dispatchIntent(
        {
          url: snapshot.location.href,
          direction: "reload",
          replace: true,
          state: snapshot.location.state,
          transition: opts?.transition === false ? "none" : opts?.transition,
          scroll: false,
          urlCommitted: true,
          previousEntry: currentEntry,
          targetKey: currentEntry.key,
          pendingGuards: guardEval.pending
        },
        0
      );
    },
    prefetch,
    cancel() {
      if (activeNavCommitted) return;
      activeNavController?.abort("cancelled");
    },
    resolve,
    buildHref(
      pattern: string,
      params?: Readonly<Record<string, string | number | readonly string[] | undefined>>,
      query?: Readonly<Record<string, QueryValueInput>>,
      hrefOpts?: HrefOptions
    ) {
      return buildHref(pattern, params, query, {
        basePath,
        trailingSlash,
        ...hrefOpts
      });
    },
    isActive,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setCommitHandler(handler) {
      legacyCommitHandler = handler;
    },
    addCommitHandler(handler) {
      commitHandlers.add(handler);
      return () => {
        commitHandlers.delete(handler);
      };
    },
    updateRoutes(nextRoutes: readonly RouteRecord[]) {
      trie = compileTrie(nextRoutes);
      const refreshedMatch = matchRoute(trie, snapshot.location.pathname);
      updateSnapshot({
        ...snapshot,
        match: refreshedMatch,
        errorLocation: null,
        errorMatch: null,
        notFound: refreshedMatch === null && unmatchedMode === "not-found"
      });
    },
    onRouteTransitionStart: (hook) => registerHook("onRouteTransitionStart", hook),
    onPreAnimationTransitionStart: (hook) =>
      registerHook("onPreAnimationTransitionStart", hook),
    onPreAnimationTransitionEnd: (hook) =>
      registerHook("onPreAnimationTransitionEnd", hook),
    onTransitionAnimationStart: (hook) =>
      registerHook("onTransitionAnimationStart", hook),
    onTransitionAnimationEnd: (hook) =>
      registerHook("onTransitionAnimationEnd", hook),
    onRouteTransitionEnd: (hook) => registerHook("onRouteTransitionEnd", hook)
  };

  if (win && !getActiveBrowserRouter()) {
    setActiveBrowserRouter(routerRef);
  }

  return routerRef;
}

import {
  Component,
  Suspense,
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode
} from "react";
import {
  getActiveBrowserRouter,
  type NavigateOptions,
  type NavigationResult,
  type RouterEngine,
  type RouterSnapshot
} from "./index.ts";
import type {
  HistoryBlockEvent,
  HistoryDirection,
  HistoryEntry,
  HistoryGuard,
  HistorySnapshot
} from "./history.ts";
import {
  createQueryBatcher,
  mergeQuery,
  parseQuery,
  type QueryCodec,
  type QueryCommitOptions,
  type QueryPatch,
  type QuerySchema,
  type QueryValues
} from "./query.ts";
import type { TransitionHooks } from "./transitions.ts";
import type { RouteMatch, RouteParamMap } from "./trie.ts";
import type { HrefOptions, QueryValueInput, RouteLocation } from "./url.ts";

export interface RouterScopeValue {
  readonly router: RouterEngine;
  readonly flushSync?: (fn: () => void) => void;
}

export interface RouterScopeProps {
  readonly router: RouterEngine;
  readonly flushSync?: (fn: () => void) => void;
  readonly children?: ReactNode;
}

export interface RouterOutletProps {
  readonly router?: RouterEngine;
  readonly flushSync?: (fn: () => void) => void;
  readonly fallback?: ReactNode;
  readonly notFound?: ReactNode;
  readonly errorFallback?: (args: {
    readonly error: unknown;
    readonly reset: () => void;
  }) => ReactNode;
}

export interface RouterHandle {
  readonly location: RouteLocation;
  readonly match: RouteMatch | null;
  readonly status: RouterSnapshot["status"];
  readonly pendingLocation: RouteLocation | null;
  readonly data: unknown;
  readonly error: unknown;
  readonly errorLocation: RouteLocation | null;
  readonly errorMatch: RouteMatch | null;
  readonly notFound: boolean;
  readonly router: RouterEngine;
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
}

export interface HistoryViewHandle {
  readonly index: number;
  readonly length: number;
  readonly entries: readonly HistoryEntry[];
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly direction: HistoryDirection;
  readonly state: unknown;
  back(): void;
  forward(): void;
  go(delta: number): void;
  traverseTo(key: string): void;
  updateCurrentState(state: unknown): void;
  block(guard: HistoryGuard): () => void;
}

export interface RouteErrorProps {
  readonly error: unknown;
  readonly reset: () => void;
}

export interface RoutePageProps {
  readonly params: RouteParamMap;
  readonly data: unknown;
  readonly location: RouteLocation;
}

export interface RouteLayoutProps {
  readonly params: RouteParamMap;
  readonly location: RouteLocation;
  readonly children?: ReactNode;
}

interface OutletBoundaryProps {
  readonly resetKey: string;
  readonly fallback?: ComponentType<RouteErrorProps> | ((args: RouteErrorProps) => ReactNode);
  readonly onReset: () => void;
  readonly children?: ReactNode;
}

interface OutletBoundaryState {
  readonly error: unknown;
}

const RouterContext = createContext<RouterScopeValue | null>(null);
const routerHandleCache = new WeakMap<RouterSnapshot, RouterHandle>();
const historyHandleCache = new WeakMap<HistorySnapshot, HistoryViewHandle>();
const EMPTY_PARAMS: RouteParamMap = Object.freeze(Object.create(null) as RouteParamMap);

function resolveRouterContext(
  explicitRouter?: RouterEngine
): { readonly router: RouterEngine; readonly flushSync?: (fn: () => void) => void } {
  const ctx = useContext(RouterContext);
  const resolved = explicitRouter ?? ctx?.router ?? getActiveBrowserRouter();
  if (!resolved) {
    if (typeof window === "undefined") {
      throw new Error(
        "@susanbdev/router: Missing <RouterScope router={...}> during SSR/server rendering"
      );
    }
    throw new Error(
      "@susanbdev/router: No active router found. Call createRouter() or mount <RouterScope router={...}>."
    );
  }
  return { router: resolved, flushSync: ctx?.flushSync };
}

function createRouterHandle(router: RouterEngine, snap: RouterSnapshot): RouterHandle {
  const cached = routerHandleCache.get(snap);
  if (cached && cached.router === router) {
    return cached;
  }
  const handle: RouterHandle = Object.freeze({
    location: snap.location,
    match: snap.match,
    status: snap.status,
    pendingLocation: snap.pendingLocation,
    data: snap.data,
    error: snap.error,
    errorLocation: snap.errorLocation,
    errorMatch: snap.errorMatch,
    notFound: snap.notFound,
    router,
    navigate: router.navigate,
    push: router.push,
    replace: router.replace,
    reload: router.reload,
    prefetch: router.prefetch,
    cancel: router.cancel,
    resolve: router.resolve,
    buildHref: router.buildHref,
    isActive: router.isActive
  });
  routerHandleCache.set(snap, handle);
  return handle;
}

function createHistoryHandle(
  router: RouterEngine,
  snap: HistorySnapshot
): HistoryViewHandle {
  const cached = historyHandleCache.get(snap);
  if (cached) return cached;
  const handle: HistoryViewHandle = Object.freeze({
    index: snap.index,
    length: snap.length,
    entries: snap.entries,
    canGoBack: snap.canGoBack,
    canGoForward: snap.canGoForward,
    direction: snap.direction,
    state: snap.state,
    back: router.history.back,
    forward: router.history.forward,
    go: router.history.go,
    traverseTo: router.history.traverseTo,
    updateCurrentState: router.history.updateCurrentState,
    block: router.history.block
  });
  historyHandleCache.set(snap, handle);
  return handle;
}

class OutletBoundary extends Component<OutletBoundaryProps, OutletBoundaryState> {
  constructor(props: OutletBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown): OutletBoundaryState {
    return { error };
  }

  override componentDidUpdate(prevProps: OutletBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  override render(): ReactNode {
    if (this.state.error !== null) {
      const reset = () => {
        this.setState({ error: null });
        this.props.onReset();
      };
      const Fallback = this.props.fallback;
      if (typeof Fallback === "function") {
        return createElement(Fallback as ComponentType<RouteErrorProps>, {
          error: this.state.error,
          reset
        });
      }
      return createElement(
        "section",
        { role: "alert", "data-vui-router-error": "true" },
        createElement("p", null, "Route render error."),
        createElement(
          "button",
          { type: "button", onClick: reset },
          "Retry route"
        )
      );
    }
    return this.props.children;
  }
}

export function RouterScope({ router, flushSync, children }: RouterScopeProps): ReactNode {
  const value = useMemo<RouterScopeValue>(
    () => ({ router, flushSync }),
    [router, flushSync]
  );
  return createElement(RouterContext.Provider, { value }, children);
}

function isPlainRecord(val: unknown): boolean {
  if (typeof val !== "object" || val === null) return false;
  if (Array.isArray(val)) return true;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function compareShallow(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date && b instanceof Date) {
    return Object.is(a.getTime(), b.getTime());
  }
  if (!isPlainRecord(a) || !isPlainRecord(b)) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const k = keysA[i]!;
    if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
    if (!Object.is(objA[k], objB[k])) return false;
  }
  return true;
}

export function useRouter(
  selector?: undefined,
  options?: { readonly router?: RouterEngine }
): RouterHandle;
export function useRouter<T>(
  selector: (handle: RouterHandle) => T,
  options?: { readonly router?: RouterEngine }
): T;
export function useRouter<T = RouterHandle>(
  selector?: (handle: RouterHandle) => T,
  options?: { readonly router?: RouterEngine }
): T | RouterHandle {
  const { router } = resolveRouterContext(options?.router);
  const selectorRef = useRef(selector);
  selectorRef.current = selector;

  const cacheRef = useRef<{
    snap: RouterSnapshot;
    selector: ((handle: RouterHandle) => T) | undefined;
    value: T | RouterHandle;
  } | null>(null);

  const getSnapshot = useCallback((): T | RouterHandle => {
    const snap = router.getSnapshot();
    const sel = selectorRef.current;
    const prev = cacheRef.current;
    if (prev && prev.snap === snap && prev.selector === sel) {
      return prev.value;
    }
    const base = createRouterHandle(router, snap);
    const next = sel ? sel(base) : base;
    if (prev && compareShallow(prev.value, next)) {
      cacheRef.current = { snap, selector: sel, value: prev.value };
      return prev.value;
    }
    cacheRef.current = { snap, selector: sel, value: next };
    return next;
  }, [router]);

  return useSyncExternalStore(router.subscribe, getSnapshot, getSnapshot);
}

export function useHistory(
  selector?: undefined,
  options?: { readonly router?: RouterEngine }
): HistoryViewHandle;
export function useHistory<T>(
  selector: (handle: HistoryViewHandle) => T,
  options?: { readonly router?: RouterEngine }
): T;
export function useHistory<T = HistoryViewHandle>(
  selector?: (handle: HistoryViewHandle) => T,
  options?: { readonly router?: RouterEngine }
): T | HistoryViewHandle {
  const { router } = resolveRouterContext(options?.router);
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const cacheRef = useRef<{
    snap: HistorySnapshot;
    selector: ((handle: HistoryViewHandle) => T) | undefined;
    value: T | HistoryViewHandle;
  } | null>(null);

  const driver = router.history as RouterEngine["history"] & {
    getSnapshot?: () => HistorySnapshot;
    subscribe?: (fn: () => void) => () => void;
  };

  const subscribe = useCallback(
    (listener: () => void) => {
      if (typeof driver.subscribe === "function") {
        return driver.subscribe(listener);
      }
      return router.subscribe(listener);
    },
    [driver, router]
  );

  const readSnap = useCallback((): HistorySnapshot => {
    if (typeof driver.getSnapshot === "function") {
      return driver.getSnapshot();
    }
    return Object.freeze({
      index: router.history.index,
      length: router.history.length,
      entries: router.history.entries,
      canGoBack: router.history.canGoBack,
      canGoForward: router.history.canGoForward,
      direction: router.history.direction,
      state: router.history.state,
      current: router.history.entries[router.history.index] ?? {
        key: "initial",
        url: "/",
        state: null,
        index: 0
      }
    });
  }, [driver, router]);

  const getSnapshot = useCallback((): T | HistoryViewHandle => {
    const snap = readSnap();
    const sel = selectorRef.current;
    const prev = cacheRef.current;
    if (prev && prev.snap === snap && prev.selector === sel) {
      return prev.value;
    }
    const base = createHistoryHandle(router, snap);
    const next = sel ? sel(base) : base;
    if (prev && compareShallow(prev.value, next)) {
      cacheRef.current = { snap, selector: sel, value: prev.value };
      return prev.value;
    }
    cacheRef.current = { snap, selector: sel, value: next };
    return next;
  }, [readSnap, router]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useParams<T extends RouteParamMap = RouteParamMap>(options?: {
  readonly router?: RouterEngine;
}): T {
  return useRouter((handle) => (handle.match?.params ?? EMPTY_PARAMS) as T, options);
}

export function useQuery<S extends QuerySchema>(
  schema: S,
  options: {
    readonly router?: RouterEngine;
    readonly defaultHistory?: QueryCommitOptions["history"];
    readonly omitDefaults?: boolean;
  } = {}
): readonly [
  QueryValues<S>,
  (patch: QueryPatch<S>, commitOptions?: QueryCommitOptions) => Promise<void>
] {
  const { router } = resolveRouterContext(options.router);
  const search = useRouter((handle) => handle.location.search, { router });

  const values = useMemo(() => parseQuery(search, schema), [search, schema]);
  const omitDefaults = options.omitDefaults;
  const defaultHistory = options.defaultHistory ?? "replace";

  const batcher = useMemo(
    () =>
      createQueryBatcher<S>(async (patch, commitOpts) => {
        const current = router.getSnapshot().location;
        const merged = mergeQuery(current.search, patch, schema, {
          omitDefaults
        });
        if (!merged.changed) return;
        const basePathname = current.href.split(/[?#]/, 1)[0] || "/";
        const target = basePathname + merged.search + current.hash;
        await router.navigate(target, {
          shallow: true,
          replace: commitOpts.history === "replace",
          scroll: commitOpts.scroll,
          transition: false
        });
      }),
    [router, schema, omitDefaults]
  );

  useEffect(() => () => batcher.clear(), [batcher]);

  const setQuery = useCallback(
    (patch: QueryPatch<S>, commitOptions: QueryCommitOptions = {}) =>
      batcher.enqueue(patch, {
        history: commitOptions.history ?? defaultHistory,
        scroll: commitOptions.scroll ?? false
      }),
    [batcher, defaultHistory]
  );

  return [values, setQuery];
}

export function useQueryParam<T, C extends QueryCodec<T, boolean>>(
  key: string,
  codec: C,
  options: {
    readonly router?: RouterEngine;
    readonly defaultHistory?: QueryCommitOptions["history"];
    readonly omitDefaults?: boolean;
  } = {}
): readonly [
  QueryValues<{ readonly [K in string]: C }>[string],
  (
    value: QueryValues<{ readonly [K in string]: C }>[string] | null | undefined,
    commitOptions?: QueryCommitOptions
  ) => Promise<void>
] {
  const singleSchema = useMemo(
    () => ({ [key]: codec }) as { readonly [K in string]: C },
    [key, codec]
  );
  const [values, setQuery] = useQuery(singleSchema, options);
  const currentValue = (values as Record<string, unknown>)[key] as QueryValues<{
    readonly [K in string]: C;
  }>[string];

  const setValue = useCallback(
    (
      next: QueryValues<{ readonly [K in string]: C }>[string] | null | undefined,
      commitOptions?: QueryCommitOptions
    ) => setQuery({ [key]: next } as QueryPatch<typeof singleSchema>, commitOptions),
    [key, setQuery, singleSchema]
  );

  return [currentValue, setValue];
}

export function useRouteTransition(
  hooks: TransitionHooks,
  options: { readonly router?: RouterEngine } = {}
): void {
  const { router } = resolveRouterContext(options.router);
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;

  useEffect(() => {
    const cleanups: Array<() => void> = [
      router.onRouteTransitionStart((ctx) => hooksRef.current.onRouteTransitionStart?.(ctx)),
      router.onPreAnimationTransitionStart((ctx) =>
        hooksRef.current.onPreAnimationTransitionStart?.(ctx)
      ),
      router.onPreAnimationTransitionEnd((ctx) =>
        hooksRef.current.onPreAnimationTransitionEnd?.(ctx)
      ),
      router.onTransitionAnimationStart((ctx) =>
        hooksRef.current.onTransitionAnimationStart?.(ctx)
      ),
      router.onTransitionAnimationEnd((ctx) =>
        hooksRef.current.onTransitionAnimationEnd?.(ctx)
      ),
      router.onRouteTransitionEnd((ctx) => hooksRef.current.onRouteTransitionEnd?.(ctx))
    ];
    return () => {
      for (const unsub of cleanups) {
        unsub();
      }
    };
  }, [router]);
}

function renderComponentNode(
  Comp: unknown,
  props: Record<string, unknown>
): ReactNode {
  if (!Comp) return null;
  if (typeof Comp === "function") {
    return createElement(Comp as ComponentType<Record<string, unknown>>, props);
  }
  return Comp as ReactNode;
}

export function RouterOutlet(props: RouterOutletProps): ReactNode {
  const resolvedCtx = resolveRouterContext(props.router);
  const router = resolvedCtx.router;
  const flushSync = props.flushSync ?? resolvedCtx.flushSync;
  const handle = useRouter(undefined, { router });

  useEffect(() => {
    if (!flushSync) return;
    if (typeof router.addCommitHandler === "function") {
      return router.addCommitHandler(({ commit }) => {
        flushSync(commit);
      });
    }
    router.setCommitHandler(({ commit }) => {
      flushSync(commit);
    });
    return () => {
      router.setCommitHandler(null);
    };
  }, [router, flushSync]);

  if (handle.error !== null && handle.error !== undefined) {
    const activeMatch = handle.errorMatch ?? handle.match;
    const routeErr = activeMatch?.route.error;
    const errLocation = handle.errorLocation ?? handle.location;
    const reset = () => {
      if (handle.errorLocation) {
        void handle.navigate(handle.errorLocation.href, { replace: true });
      } else {
        void handle.reload();
      }
    };
    let errorContent: ReactNode;
    if (typeof routeErr === "function") {
      errorContent = createElement(routeErr as ComponentType<RouteErrorProps>, {
        error: handle.error,
        reset
      });
    } else if (props.errorFallback) {
      errorContent = props.errorFallback({ error: handle.error, reset });
    } else {
      errorContent = createElement(
        "section",
        { role: "alert", "data-vui-router-error": "true" },
        createElement("p", null, "Route failed to load."),
        createElement("button", { type: "button", onClick: reset }, "Retry")
      );
    }

    const parentMatch = handle.match ?? handle.errorMatch;
    const layouts = parentMatch?.layouts ?? [];
    for (let i = layouts.length - 1; i >= 0; i -= 1) {
      const Layout = layouts[i];
      if (!Layout) continue;
      errorContent = createElement(
        Layout as ComponentType<RouteLayoutProps>,
        {
          params: parentMatch?.params ?? EMPTY_PARAMS,
          location: errLocation
        },
        errorContent
      );
    }

    return createElement(
      "div",
      {
        "data-router-outlet": "true",
        "data-nav-status": handle.status
      },
      errorContent
    );
  }

  let content: ReactNode = null;
  const match = handle.match;
  const boundaryResetKey = `${handle.location.key}:${handle.location.pathname}:${handle.location.search}`;
  const boundaryFallback =
    (match?.route.error as ComponentType<RouteErrorProps> | undefined) ??
    props.errorFallback;

  if (handle.notFound || !match) {
    const nf = match?.route.notFound ?? router.notFoundComponent;
    const nfNode = nf
      ? renderComponentNode(nf, { location: handle.location })
      : (props.notFound ?? null);
    content = createElement(
      OutletBoundary,
      {
        resetKey: boundaryResetKey,
        fallback: boundaryFallback,
        onReset: () => {
          void handle.reload();
        }
      },
      nfNode
    );
  } else {
    content = renderComponentNode(match.route.component, {
      params: match.params,
      data: handle.data,
      location: handle.location
    });

    const loadingFallback = match.route.loading
      ? renderComponentNode(match.route.loading, { location: handle.location })
      : props.fallback;
    if (loadingFallback) {
      content = createElement(Suspense, { fallback: loadingFallback }, content);
    }

    const templates = match.route.templates ?? [];
    for (let i = templates.length - 1; i >= 0; i -= 1) {
      const Tpl = templates[i];
      if (!Tpl) continue;
      content = createElement(
        Tpl as ComponentType<RouteLayoutProps & { readonly key?: string }>,
        {
          key: `tpl:${handle.location.pathname}:${i}`,
          params: match.params,
          location: handle.location
        },
        content
      );
    }

    content = createElement(
      OutletBoundary,
      {
        resetKey: boundaryResetKey,
        fallback: boundaryFallback,
        onReset: () => {
          void handle.reload();
        }
      },
      content
    );

    const layouts = match.layouts;
    for (let i = layouts.length - 1; i >= 0; i -= 1) {
      const Layout = layouts[i];
      if (!Layout) continue;
      content = createElement(
        Layout as ComponentType<RouteLayoutProps>,
        {
          params: match.params,
          location: handle.location
        },
        content
      );
    }
  }

  return createElement(
    "div",
    {
      "data-router-outlet": "true",
      "data-nav-status": handle.status
    },
    content
  );
}

export type { HistoryBlockEvent, HistoryGuard };

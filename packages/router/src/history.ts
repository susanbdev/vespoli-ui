import { applyBasePath, sanitizeRouteUrl, stripBasePath } from "./url.ts";

export type HistoryDirection =
  | "initial"
  | "push"
  | "replace"
  | "back"
  | "forward"
  | "reload";

export interface HistoryEntry {
  readonly key: string;
  readonly url: string;
  readonly state: unknown;
  readonly index: number;
}

export interface HistoryBlockEvent {
  readonly from: HistoryEntry;
  readonly to: string;
  readonly direction: HistoryDirection;
  readonly canPrevent: boolean;
}

export type HistoryGuard = (
  event: HistoryBlockEvent
) => boolean | void | Promise<boolean | void>;

export interface HistorySnapshot {
  readonly index: number;
  readonly length: number;
  readonly entries: readonly HistoryEntry[];
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly direction: HistoryDirection;
  readonly state: unknown;
  readonly current: HistoryEntry;
}

export interface HistoryHandle {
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

export interface NavigationIntent {
  readonly url: string;
  readonly direction: HistoryDirection;
  readonly replace: boolean;
  readonly state: unknown;
  readonly transition?: string;
  readonly scroll?: boolean;
  readonly sourceElement?: Element | null;
  readonly signal?: AbortSignal;
  readonly urlCommitted: boolean;
  readonly previousEntry: HistoryEntry;
  readonly targetKey?: string;
  readonly pendingGuards?: readonly Promise<boolean | void>[];
}

export interface GuardEvalResult {
  readonly blocked: boolean;
  readonly pending: readonly Promise<boolean | void>[];
}

export interface CommitUrlInput {
  readonly url: string;
  readonly replace: boolean;
  readonly state: unknown;
  readonly direction: HistoryDirection;
}

export interface DriverOptions {
  readonly initialUrl?: string;
  readonly basePath?: string;
  readonly win?: Window;
  readonly shouldIntercept?: (
    url: string,
    info: { readonly hashOnly: boolean; readonly sourceElement: Element | null }
  ) => boolean;
  readonly canNavigateSync?: (intent: NavigationIntent) => boolean;
  readonly onDispatch: (intent: NavigationIntent) => Promise<void>;
}

export interface HistoryDriver extends HistoryHandle {
  start(): void;
  stop(): void;
  getSnapshot(): HistorySnapshot;
  subscribe(listener: () => void): () => void;
  commitUrl(input: CommitUrlInput): HistoryEntry;
  syncFromExternalRollback(entry: HistoryEntry): void;
  evaluateAsyncGuards(event: HistoryBlockEvent): Promise<boolean>;
  hasAsyncGuards(): boolean;
  evaluateSyncGuards(event: HistoryBlockEvent): boolean;
  evaluateSyncGuardsDetailed(event: HistoryBlockEvent): GuardEvalResult;
  awaitPendingGuards(pending: readonly Promise<boolean | void>[]): Promise<boolean>;
}

interface NavEntryLike {
  readonly key: string;
  readonly id: string;
  readonly url: string | null;
  readonly index: number;
  getState(): unknown;
}

interface NavigateEventLike extends Event {
  readonly canIntercept: boolean;
  readonly hashChange: boolean;
  readonly downloadRequest: string | null;
  readonly formData: FormData | null;
  readonly navigationType: "push" | "replace" | "traverse" | "reload";
  readonly destination: {
    readonly url: string;
    readonly key: string | null;
    readonly index: number;
    getState(): unknown;
  };
  readonly signal: AbortSignal;
  readonly sourceElement: Element | null;
  readonly info: unknown;
  intercept(options: {
    readonly handler?: () => Promise<void> | void;
    readonly focusReset?: "after-transition" | "manual";
    readonly scroll?: "after-transition" | "manual";
  }): void;
}

interface NavigationApiLike {
  readonly currentEntry: NavEntryLike | null;
  entries(): NavEntryLike[];
  navigate(
    url: string,
    options?: {
      readonly state?: unknown;
      readonly history?: "auto" | "push" | "replace";
      readonly info?: unknown;
    }
  ): { readonly committed?: Promise<unknown>; readonly finished?: Promise<unknown> } | undefined;
  traverseTo(key: string, options?: { readonly info?: unknown }): {
    readonly committed?: Promise<unknown>;
    readonly finished?: Promise<unknown>;
  } | undefined;
  back(options?: { readonly info?: unknown }): void;
  forward(options?: { readonly info?: unknown }): void;
  updateCurrentEntry(options: { readonly state: unknown }): void;
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

interface WrappedState {
  readonly __vuiHistory?: {
    readonly key: string;
    readonly index: number;
    readonly appState: unknown;
  };
  readonly [key: string]: unknown;
}

const CLICK_STALENESS_MS = 250;
const DEFAULT_ORIGIN = "https://router.local";

function mintKey(seq: number): string {
  return `vui-${seq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function unwrapState(raw: unknown): { readonly key?: string; readonly index?: number; readonly appState: unknown } {
  if (raw && typeof raw === "object" && "__vuiHistory" in raw) {
    const meta = (raw as WrappedState).__vuiHistory;
    if (meta && typeof meta === "object") {
      return { key: meta.key, index: meta.index, appState: meta.appState ?? null };
    }
  }
  return { appState: raw ?? null };
}

function wrapState(key: string, index: number, appState: unknown, baseRaw?: unknown): Record<string, unknown> {
  const base =
    baseRaw && typeof baseRaw === "object" && !Array.isArray(baseRaw)
      ? { ...(baseRaw as Record<string, unknown>) }
      : {};
  base.__vuiHistory = { key, index, appState: appState ?? null };
  return base;
}

function findAnchorFromEvent(event: Event): HTMLAnchorElement | null {
  if (typeof (event as { composedPath?: unknown }).composedPath === "function") {
    const path = event.composedPath();
    for (const node of path) {
      if (
        node &&
        typeof node === "object" &&
        "tagName" in node &&
        String((node as { tagName: string }).tagName).toUpperCase() === "A" &&
        typeof (node as Element).getAttribute === "function" &&
        (node as Element).hasAttribute("href")
      ) {
        return node as HTMLAnchorElement;
      }
    }
  }
  const target = event.target as { closest?: (s: string) => Element | null } | null;
  if (target && typeof target.closest === "function") {
    const el = target.closest("a[href]");
    return el as HTMLAnchorElement | null;
  }
  return null;
}

function isOptedOutLink(anchor: Element): boolean {
  if (anchor.hasAttribute("download")) return true;
  if (anchor.getAttribute("data-router") === "off") return true;
  if (anchor.hasAttribute("data-router-ignore")) return true;
  if (anchor.closest?.("[data-router='off'], [data-router-ignore]")) return true;
  const target = anchor.getAttribute("target");
  if (target && target !== "_self") return true;
  const rel = anchor.getAttribute("rel");
  if (rel && /\bexternal\b/i.test(rel)) return true;
  return false;
}

function readLinkOptions(el: Element | null): {
  readonly replace: boolean;
  readonly scroll: boolean;
  readonly transition?: string;
} {
  if (!el) return { replace: false, scroll: true };
  const replaceAttr = el.getAttribute("data-replace");
  const scrollAttr = el.getAttribute("data-scroll");
  const transitionAttr = el.getAttribute("data-transition") ?? undefined;
  return {
    replace: replaceAttr !== null && replaceAttr !== "false",
    scroll: scrollAttr !== "false" && scrollAttr !== "preserve",
    transition: transitionAttr
  };
}

export function createHistoryDriver(options: DriverOptions): HistoryDriver {
  const win = options.win ?? (typeof window !== "undefined" ? window : undefined);
  const doc = win?.document;
  const rawNav = win
    ? ((win as unknown as { readonly navigation?: NavigationApiLike }).navigation ?? undefined)
    : undefined;
  const hasNavApi = Boolean(
    rawNav &&
      typeof rawNav.addEventListener === "function" &&
      typeof rawNav.entries === "function"
  );
  const hasDomHistory = Boolean(win && doc && win.history && typeof win.history.pushState === "function");

  let keySeq = 1;
  let direction: HistoryDirection = "initial";
  let started = false;
  let ignorePopCount = 0;
  let internalCommit = false;
  let lastClickRecord: { element: Element; time: number } | null = null;

  const listeners = new Set<() => void>();
  const guards = new Set<HistoryGuard>();

  function getOrigin(): string {
    if (win?.location?.origin && win.location.origin !== "null") {
      return win.location.origin;
    }
    return DEFAULT_ORIGIN;
  }

  function toRouteUrl(safeUrl: string): string {
    if (!options.basePath) return safeUrl;
    const u = new URL(safeUrl, getOrigin());
    const stripped = stripBasePath(u.pathname, options.basePath);
    if (stripped === null) return safeUrl;
    return stripped + u.search + u.hash;
  }

  function initialEntryUrl(): string {
    if (win?.location) {
      const safe = sanitizeRouteUrl(
        win.location.pathname + win.location.search + win.location.hash,
        getOrigin()
      );
      return safe ? toRouteUrl(safe) : "/";
    }
    const safe = sanitizeRouteUrl(options.initialUrl ?? "/", DEFAULT_ORIGIN);
    return safe ? toRouteUrl(safe) : "/";
  }

  let memEntries: HistoryEntry[] = [
    Object.freeze({
      key: mintKey(keySeq++),
      url: initialEntryUrl(),
      state: hasDomHistory ? unwrapState(win!.history.state).appState : null,
      index: 0
    })
  ];
  let memIndex = 0;

  function buildEntriesFromNav(): { entries: readonly HistoryEntry[]; index: number } {
    const origin = getOrigin();
    const rawEntries = rawNav!.entries();
    const mapped: HistoryEntry[] = [];
    const currentId = rawNav!.currentEntry?.id;
    let activeIdx = 0;

    for (const item of rawEntries) {
      const safe = item.url ? sanitizeRouteUrl(item.url, origin) : null;
      if (!safe) continue;
      const idx = mapped.length;
      if (item.id === currentId) {
        activeIdx = idx;
      }
      const unwrapped = unwrapState(item.getState());
      mapped.push(
        Object.freeze({
          key: item.key,
          url: toRouteUrl(safe),
          state: unwrapped.appState,
          index: idx
        })
      );
    }

    if (mapped.length === 0) {
      const fallback = Object.freeze({
        key: rawNav!.currentEntry?.key ?? "initial",
        url: initialEntryUrl(),
        state: null,
        index: 0
      });
      return { entries: Object.freeze([fallback]), index: 0 };
    }
    return { entries: Object.freeze(mapped), index: activeIdx };
  }

  function computeSnapshot(): HistorySnapshot {
    if (hasNavApi) {
      const { entries, index } = buildEntriesFromNav();
      const current = entries[index] ?? entries[0]!;
      return Object.freeze({
        index,
        length: entries.length,
        entries,
        canGoBack: index > 0,
        canGoForward: index < entries.length - 1,
        direction,
        state: current.state,
        current
      });
    }

    const frozenEntries = Object.freeze(memEntries.map((entry) => Object.freeze({ ...entry })));
    const current = frozenEntries[memIndex] ?? frozenEntries[0]!;
    return Object.freeze({
      index: memIndex,
      length: frozenEntries.length,
      entries: frozenEntries,
      canGoBack: memIndex > 0,
      canGoForward: memIndex < frozenEntries.length - 1,
      direction,
      state: current.state,
      current
    });
  }

  let cachedSnapshot = computeSnapshot();

  function refreshSnapshot(): void {
    const next = computeSnapshot();
    const prev = cachedSnapshot;
    const unchanged =
      prev.index === next.index &&
      prev.length === next.length &&
      prev.direction === next.direction &&
      prev.current.key === next.current.key &&
      prev.current.url === next.current.url &&
      Object.is(prev.state, next.state);
    if (unchanged) return;
    cachedSnapshot = next;
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function evaluateSyncGuardsDetailed(event: HistoryBlockEvent): GuardEvalResult {
    const pending: Array<Promise<boolean | void>> = [];
    for (const guard of [...guards]) {
      const result = guard(event);
      if (result === false) {
        return { blocked: true, pending: [] };
      }
      if (
        result !== null &&
        (typeof result === "object" || typeof result === "function") &&
        typeof (result as { then?: unknown }).then === "function"
      ) {
        pending.push(Promise.resolve(result));
      }
    }
    return { blocked: false, pending };
  }

  async function awaitPendingGuards(
    pending: readonly Promise<boolean | void>[]
  ): Promise<boolean> {
    for (const task of pending) {
      const result = await task;
      if (result === false) return false;
    }
    return true;
  }

  function evaluateSyncGuards(event: HistoryBlockEvent): boolean {
    return !evaluateSyncGuardsDetailed(event).blocked;
  }

  async function evaluateAsyncGuards(event: HistoryBlockEvent): Promise<boolean> {
    const detailed = evaluateSyncGuardsDetailed(event);
    if (detailed.blocked) return false;
    return awaitPendingGuards(detailed.pending);
  }

  function hasAsyncGuards(): boolean {
    return guards.size > 0;
  }

  function isHashOnlyChange(fromUrl: string, toUrl: string): boolean {
    const origin = getOrigin();
    const a = new URL(fromUrl, origin);
    const b = new URL(toUrl, origin);
    return a.pathname === b.pathname && a.search === b.search && a.hash !== b.hash;
  }

  function onCaptureClick(event: Event): void {
    if (!doc) return;
    const anchor = findAnchorFromEvent(event);
    if (anchor) {
      lastClickRecord = { element: anchor, time: Date.now() };
    }
  }

  function onBubbleClick(event: Event): void {
    if (!win || !doc) return;
    const mouse = event as MouseEvent;
    if (
      mouse.defaultPrevented ||
      mouse.button !== 0 ||
      mouse.metaKey ||
      mouse.ctrlKey ||
      mouse.shiftKey ||
      mouse.altKey
    ) {
      return;
    }
    const anchor = findAnchorFromEvent(event);
    if (!anchor || isOptedOutLink(anchor)) return;
    const rawHref = anchor.getAttribute("href");
    if (rawHref === null) return;
    const currentSnap = computeSnapshot();
    const currentFullHref = applyBasePath(currentSnap.current.url, options.basePath);
    const safeUrl = sanitizeRouteUrl(rawHref, getOrigin(), currentFullHref);
    if (!safeUrl) return;
    if (options.basePath && stripBasePath(safeUrl, options.basePath) === null) {
      return;
    }

    const routeUrl = toRouteUrl(safeUrl);
    const hashOnly = isHashOnlyChange(currentSnap.current.url, routeUrl);
    const should = options.shouldIntercept
      ? options.shouldIntercept(safeUrl, { hashOnly, sourceElement: anchor })
      : !hashOnly;
    if (!should) return;

    const linkOpts = readLinkOptions(anchor);
    const nextDirection: HistoryDirection = linkOpts.replace ? "replace" : "push";
    const blockEvent: HistoryBlockEvent = {
      from: currentSnap.current,
      to: routeUrl,
      direction: nextDirection,
      canPrevent: true
    };
    const guardEval = evaluateSyncGuardsDetailed(blockEvent);
    if (guardEval.blocked) {
      event.preventDefault();
      return;
    }
    const intent: NavigationIntent = {
      url: safeUrl,
      direction: nextDirection,
      replace: linkOpts.replace,
      state: null,
      transition: linkOpts.transition,
      scroll: linkOpts.scroll,
      sourceElement: anchor,
      urlCommitted: false,
      previousEntry: currentSnap.current,
      pendingGuards: guardEval.pending
    };

    if (options.canNavigateSync && !options.canNavigateSync(intent)) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    void options.onDispatch(intent);
  }

  function onPopState(event: Event): void {
    if (!win || !hasDomHistory) return;
    if (ignorePopCount > 0) {
      ignorePopCount -= 1;
      return;
    }

    const safeUrl = sanitizeRouteUrl(
      win.location.pathname + win.location.search + win.location.hash,
      getOrigin()
    );
    if (!safeUrl) return;
    if (options.basePath && stripBasePath(safeUrl, options.basePath) === null) {
      return;
    }

    const routeUrl = toRouteUrl(safeUrl);
    const popEvent = event as PopStateEvent;
    const meta = unwrapState(popEvent.state);
    const prevIdx = memIndex;
    const prevEntry = memEntries[prevIdx]!;

    let nextIdx = typeof meta.index === "number" ? meta.index : -1;
    if (nextIdx < 0 && meta.key) {
      nextIdx = memEntries.findIndex((entry) => entry.key === meta.key);
    }

    let nextDirection: HistoryDirection = "back";
    if (nextIdx >= 0) {
      nextDirection = nextIdx > prevIdx ? "forward" : nextIdx < prevIdx ? "back" : "reload";
    }

    const blockEvent: HistoryBlockEvent = {
      from: prevEntry,
      to: routeUrl,
      direction: nextDirection,
      canPrevent: true
    };
    const guardEval = evaluateSyncGuardsDetailed(blockEvent);
    const intent: NavigationIntent = {
      url: safeUrl,
      direction: nextDirection,
      replace: false,
      state: meta.appState,
      scroll: true,
      urlCommitted: true,
      previousEntry: prevEntry,
      targetKey: meta.key,
      pendingGuards: guardEval.pending
    };

    if (guardEval.blocked || (options.canNavigateSync && !options.canNavigateSync(intent))) {
      if (nextIdx >= 0 && nextIdx !== prevIdx) {
        ignorePopCount += 1;
        win.history.go(prevIdx - nextIdx);
      } else {
        win.history.replaceState(
          wrapState(prevEntry.key, prevEntry.index, prevEntry.state),
          "",
          applyBasePath(prevEntry.url, options.basePath)
        );
      }
      return;
    }

    if (nextIdx >= 0 && nextIdx < memEntries.length) {
      memIndex = nextIdx;
    } else {
      const insertAt = Math.min(memEntries.length, prevIdx + 1);
      const inserted = Object.freeze({
        key: meta.key ?? mintKey(keySeq++),
        url: routeUrl,
        state: meta.appState,
        index: insertAt
      });
      memEntries = [
        ...memEntries.slice(0, insertAt),
        inserted,
        ...memEntries.slice(insertAt)
      ].map((item, idx) => Object.freeze({ ...item, index: idx }));
      memIndex = insertAt;
    }
    direction = nextDirection;
    refreshSnapshot();
    void options.onDispatch(intent);
  }

  function onNavigate(rawEvent: Event): void {
    const event = rawEvent as NavigateEventLike;
    if (!win || !rawNav) return;

    const infoObj =
      event.info && typeof event.info === "object"
        ? (event.info as Record<string, unknown>)
        : null;

    if (infoObj?.vuiInternalCommit === true || internalCommit) {
      if (event.canIntercept) {
        event.intercept({
          focusReset: "manual",
          scroll: "manual",
          handler: () => Promise.resolve()
        });
      }
      return;
    }

    if (!event.canIntercept || event.downloadRequest !== null || event.formData !== null) {
      return;
    }

    const safeUrl = sanitizeRouteUrl(event.destination.url, getOrigin());
    if (!safeUrl) return;
    if (options.basePath && stripBasePath(safeUrl, options.basePath) === null) {
      return;
    }

    let sourceEl = event.sourceElement;
    if (!sourceEl && lastClickRecord && Date.now() - lastClickRecord.time <= CLICK_STALENESS_MS) {
      sourceEl = lastClickRecord.element;
    }
    lastClickRecord = null;

    if (sourceEl && isOptedOutLink(sourceEl)) {
      return;
    }

    const routeUrl = toRouteUrl(safeUrl);
    const currentSnap = computeSnapshot();
    const hashOnly = event.hashChange || isHashOnlyChange(currentSnap.current.url, routeUrl);
    const should = options.shouldIntercept
      ? options.shouldIntercept(safeUrl, { hashOnly, sourceElement: sourceEl })
      : !hashOnly;
    if (!should) return;

    let navDir: HistoryDirection =
      event.navigationType === "traverse"
        ? event.destination.index > currentSnap.index
          ? "forward"
          : "back"
        : event.navigationType;

    const linkOpts = readLinkOptions(sourceEl);
    const isReplace = event.navigationType === "replace" || linkOpts.replace;
    if (event.navigationType === "push" && linkOpts.replace) {
      navDir = "replace";
    }

    const destState = unwrapState(event.destination.getState()).appState;
    const blockEvent: HistoryBlockEvent = {
      from: currentSnap.current,
      to: routeUrl,
      direction: navDir,
      canPrevent: rawEvent.cancelable !== false
    };
    const guardEval = evaluateSyncGuardsDetailed(blockEvent);
    if (guardEval.blocked) {
      rawEvent.preventDefault();
      return;
    }

    const intent: NavigationIntent = {
      url: safeUrl,
      direction: navDir,
      replace: isReplace,
      state: infoObj && "state" in infoObj ? infoObj.state : destState,
      transition: typeof infoObj?.transition === "string" ? infoObj.transition : linkOpts.transition,
      scroll: typeof infoObj?.scroll === "boolean" ? infoObj.scroll : linkOpts.scroll,
      sourceElement: sourceEl,
      signal: event.signal,
      urlCommitted: true,
      previousEntry: currentSnap.current,
      targetKey: event.destination.key ?? undefined,
      pendingGuards: guardEval.pending
    };

    if (options.canNavigateSync && !options.canNavigateSync(intent)) {
      rawEvent.preventDefault();
      return;
    }

    event.intercept({
      focusReset: "manual",
      scroll: "manual",
      handler: async () => {
        direction = navDir;
        refreshSnapshot();
        await options.onDispatch(intent);
        refreshSnapshot();
      }
    });
  }

  function onCurrentEntryChange(): void {
    refreshSnapshot();
  }

  function start(): void {
    if (started) return;
    started = true;
    if (!win || !doc) return;

    if (hasNavApi && rawNav) {
      doc.addEventListener("click", onCaptureClick, { capture: true, passive: true });
      rawNav.addEventListener("navigate", onNavigate);
      rawNav.addEventListener("currententrychange", onCurrentEntryChange);
      refreshSnapshot();
      return;
    }

    if (hasDomHistory) {
      const current = memEntries[memIndex]!;
      try {
        win.history.replaceState(
          wrapState(current.key, current.index, current.state, win.history.state),
          "",
          win.location.pathname + win.location.search + win.location.hash
        );
      } catch {
        // Ignore SecurityError in restricted environments
      }
      doc.addEventListener("click", onBubbleClick);
      win.addEventListener("popstate", onPopState);
      refreshSnapshot();
    }
  }

  function stop(): void {
    if (!started) return;
    started = false;
    if (!win || !doc) return;
    if (hasNavApi && rawNav) {
      doc.removeEventListener("click", onCaptureClick, { capture: true });
      rawNav.removeEventListener("navigate", onNavigate);
      rawNav.removeEventListener("currententrychange", onCurrentEntryChange);
      return;
    }
    if (hasDomHistory) {
      doc.removeEventListener("click", onBubbleClick);
      win.removeEventListener("popstate", onPopState);
    }
  }

  function attachNavSuppression(
    res: { readonly committed?: Promise<unknown>; readonly finished?: Promise<unknown> } | undefined
  ): void {
    res?.committed?.catch(() => undefined);
    res?.finished?.catch(() => undefined);
  }

  function commitUrl(input: CommitUrlInput): HistoryEntry {
    const safe = sanitizeRouteUrl(input.url, getOrigin()) ?? "/";
    const routeUrl = toRouteUrl(safe);
    const fullUrl = applyBasePath(routeUrl, options.basePath);
    direction = input.direction;

    if (hasNavApi && rawNav) {
      const currentSnap = computeSnapshot();
      const targetFull = applyBasePath(routeUrl, options.basePath);
      const currentFull = applyBasePath(currentSnap.current.url, options.basePath);
      if (!input.replace || targetFull !== currentFull) {
        internalCommit = true;
        try {
          const key = input.replace ? currentSnap.current.key : mintKey(keySeq++);
          const wrapped = wrapState(
            key,
            input.replace ? currentSnap.index : currentSnap.index + 1,
            input.state
          );
          attachNavSuppression(
            rawNav.navigate(fullUrl, {
              history: input.replace ? "replace" : "push",
              state: wrapped,
              info: { vuiInternalCommit: true }
            })
          );
        } finally {
          internalCommit = false;
        }
      } else if (input.state !== undefined) {
        const wrapped = wrapState(currentSnap.current.key, currentSnap.index, input.state);
        rawNav.updateCurrentEntry({ state: wrapped });
      }
      refreshSnapshot();
      return cachedSnapshot.current;
    }

    if (input.replace) {
      const prev = memEntries[memIndex]!;
      const updated = Object.freeze({
        key: prev.key,
        url: routeUrl,
        state: input.state ?? null,
        index: memIndex
      });
      memEntries[memIndex] = updated;
      if (hasDomHistory && win) {
        win.history.replaceState(
          wrapState(updated.key, updated.index, updated.state),
          "",
          fullUrl
        );
      }
      refreshSnapshot();
      return updated;
    }

    const nextIdx = memIndex + 1;
    const nextEntry = Object.freeze({
      key: mintKey(keySeq++),
      url: routeUrl,
      state: input.state ?? null,
      index: nextIdx
    });
    memEntries = [...memEntries.slice(0, nextIdx), nextEntry];
    memIndex = nextIdx;
    if (hasDomHistory && win) {
      win.history.pushState(wrapState(nextEntry.key, nextEntry.index, nextEntry.state), "", fullUrl);
    }
    refreshSnapshot();
    return nextEntry;
  }

  function syncFromExternalRollback(entry: HistoryEntry): void {
    const safe = sanitizeRouteUrl(entry.url, getOrigin()) ?? "/";
    const routeUrl = toRouteUrl(safe);
    if (hasNavApi && rawNav) {
      const target = rawNav.entries().find((item) => item.key === entry.key);
      internalCommit = true;
      try {
        if (target) {
          attachNavSuppression(
            rawNav.traverseTo(target.key, { info: { vuiInternalCommit: true } })
          );
        } else {
          attachNavSuppression(
            rawNav.navigate(applyBasePath(routeUrl, options.basePath), {
              history: "replace",
              state: wrapState(entry.key, entry.index, entry.state),
              info: { vuiInternalCommit: true }
            })
          );
        }
      } finally {
        internalCommit = false;
      }
      refreshSnapshot();
      return;
    }

    const prevIdx = memIndex;
    const idx = memEntries.findIndex((item) => item.key === entry.key);
    if (idx >= 0) {
      memIndex = idx;
      if (hasDomHistory && win) {
        const delta = idx - prevIdx;
        if (delta !== 0) {
          ignorePopCount += 1;
          win.history.go(delta);
        } else {
          win.history.replaceState(
            wrapState(entry.key, idx, entry.state),
            "",
            applyBasePath(routeUrl, options.basePath)
          );
        }
      }
    } else {
      memEntries[memIndex] = Object.freeze({ ...entry, url: routeUrl, index: memIndex });
      if (hasDomHistory && win) {
        win.history.replaceState(
          wrapState(entry.key, memIndex, entry.state),
          "",
          applyBasePath(routeUrl, options.basePath)
        );
      }
    }
    refreshSnapshot();
  }

  function traverseDelta(delta: number): void {
    if (!Number.isInteger(delta) || delta === 0) return;
    const snap = computeSnapshot();
    const targetIdx = snap.index + delta;
    if (targetIdx < 0 || targetIdx >= snap.entries.length) {
      if (hasDomHistory && win && !hasNavApi) {
        win.history.go(delta);
      }
      return;
    }
    const target = snap.entries[targetIdx]!;
    traverseTo(target.key);
  }

  function back(): void {
    traverseDelta(-1);
  }

  function forward(): void {
    traverseDelta(1);
  }

  function go(delta: number): void {
    if (delta === 0) {
      const snap = computeSnapshot();
      const blockEvent: HistoryBlockEvent = {
        from: snap.current,
        to: snap.current.url,
        direction: "reload",
        canPrevent: true
      };
      const guardEval = evaluateSyncGuardsDetailed(blockEvent);
      if (guardEval.blocked) return;
      const reloadIntent: NavigationIntent = {
        url: applyBasePath(snap.current.url, options.basePath),
        direction: "reload",
        replace: true,
        state: snap.current.state,
        scroll: true,
        urlCommitted: true,
        previousEntry: snap.current,
        targetKey: snap.current.key,
        pendingGuards: guardEval.pending
      };
      if (options.canNavigateSync && !options.canNavigateSync(reloadIntent)) {
        return;
      }
      void options.onDispatch(reloadIntent);
      return;
    }
    traverseDelta(delta);
  }

  function traverseTo(key: string): void {
    const snap = computeSnapshot();
    const target = snap.entries.find((item) => item.key === key);
    if (!target) return;
    const targetIdx = target.index;
    const navDir: HistoryDirection =
      targetIdx > snap.index ? "forward" : targetIdx < snap.index ? "back" : "reload";

    if (hasNavApi && rawNav) {
      if (targetIdx === snap.index) {
        go(0);
        return;
      }
      attachNavSuppression(rawNav.traverseTo(key));
      return;
    }

    if (hasDomHistory && win) {
      const delta = targetIdx - snap.index;
      if (delta !== 0) {
        win.history.go(delta);
      } else {
        go(0);
      }
      return;
    }

    const blockEvent: HistoryBlockEvent = {
      from: snap.current,
      to: target.url,
      direction: navDir,
      canPrevent: true
    };
    const guardEval = evaluateSyncGuardsDetailed(blockEvent);
    if (guardEval.blocked) return;
    const intent: NavigationIntent = {
      url: applyBasePath(target.url, options.basePath),
      direction: navDir,
      replace: false,
      state: target.state,
      scroll: true,
      urlCommitted: true,
      previousEntry: snap.current,
      targetKey: target.key,
      pendingGuards: guardEval.pending
    };
    if (options.canNavigateSync && !options.canNavigateSync(intent)) {
      return;
    }
    memIndex = targetIdx;
    direction = navDir;
    refreshSnapshot();
    void options.onDispatch(intent);
  }

  function updateCurrentState(state: unknown): void {
    const snap = computeSnapshot();
    if (hasNavApi && rawNav) {
      rawNav.updateCurrentEntry({
        state: wrapState(snap.current.key, snap.index, state)
      });
      refreshSnapshot();
      return;
    }
    const updated = Object.freeze({
      ...snap.current,
      state: state ?? null
    });
    memEntries[memIndex] = updated;
    if (hasDomHistory && win) {
      win.history.replaceState(
        wrapState(updated.key, updated.index, updated.state, win.history.state),
        "",
        applyBasePath(updated.url, options.basePath)
      );
    }
    refreshSnapshot();
  }

  function block(guard: HistoryGuard): () => void {
    guards.add(guard);
    return () => {
      guards.delete(guard);
    };
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    get index() {
      return computeSnapshot().index;
    },
    get length() {
      return computeSnapshot().length;
    },
    get entries() {
      return computeSnapshot().entries;
    },
    get canGoBack() {
      return computeSnapshot().canGoBack;
    },
    get canGoForward() {
      return computeSnapshot().canGoForward;
    },
    get direction() {
      return computeSnapshot().direction;
    },
    get state() {
      return computeSnapshot().state;
    },
    back,
    forward,
    go,
    traverseTo,
    updateCurrentState,
    block,
    start,
    stop,
    getSnapshot: () => cachedSnapshot,
    subscribe,
    commitUrl,
    syncFromExternalRollback,
    evaluateAsyncGuards,
    hasAsyncGuards,
    evaluateSyncGuards,
    evaluateSyncGuardsDetailed,
    awaitPendingGuards
  };
}

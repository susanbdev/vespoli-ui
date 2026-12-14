import type { AssetCache, RouteAsset } from "./assets.ts";
import type { HistoryDirection } from "./history.ts";
import type { RouteMatch } from "./trie.ts";
import type { RouteLocation } from "./url.ts";

export type TransitionOutcome =
  | "completed"
  | "cancelled"
  | "redirected"
  | "superseded"
  | "error";

export type AnimationOutcome =
  | "completed"
  | "superseded"
  | "reduced-motion"
  | "skipped"
  | "unsupported";

export type TransitionPhase = "idle" | "loading" | "pre-animating" | "animating";

export type TransitionHookName =
  | "onRouteTransitionStart"
  | "onPreAnimationTransitionStart"
  | "onPreAnimationTransitionEnd"
  | "onTransitionAnimationStart"
  | "onTransitionAnimationEnd"
  | "onRouteTransitionEnd";

export interface RedirectDirective {
  readonly url: string;
  readonly replace: boolean;
}

export interface TransitionContext {
  readonly navigationId: number;
  readonly from: RouteLocation;
  readonly to: RouteLocation;
  readonly match: RouteMatch | null;
  readonly direction: HistoryDirection;
  readonly transition?: string;
  readonly signal: AbortSignal;
  readonly trigger: Element | null;
  readonly root: Element | null;
  readonly data: unknown;
  readonly outcome?: TransitionOutcome;
  readonly animationOutcome?: AnimationOutcome;
  readonly error?: unknown;
  readonly durationMs: number;
  redirect(url: string, options?: { readonly replace?: boolean }): void;
  cancel(): void;
}

export type TransitionHook = (ctx: TransitionContext) => void | Promise<void>;

export interface TransitionHooks {
  readonly onRouteTransitionStart?: TransitionHook;
  readonly onPreAnimationTransitionStart?: TransitionHook;
  readonly onPreAnimationTransitionEnd?: TransitionHook;
  readonly onTransitionAnimationStart?: TransitionHook;
  readonly onTransitionAnimationEnd?: TransitionHook;
  readonly onRouteTransitionEnd?: TransitionHook;
}

export interface TransitionResult {
  readonly outcome: TransitionOutcome;
  readonly animationOutcome: AnimationOutcome;
  readonly redirect?: RedirectDirective;
  readonly error?: unknown;
  readonly data: unknown;
  readonly durationMs: number;
}

export interface PipelineInput {
  readonly navigationId: number;
  readonly from: RouteLocation;
  readonly to: RouteLocation;
  readonly match: RouteMatch | null;
  readonly direction: HistoryDirection;
  readonly transition?: string;
  readonly controller: AbortController;
  readonly trigger: Element | null;
  readonly root: Element | null;
  readonly doc?: Document;
  readonly assetCache: AssetCache;
  readonly assets: readonly RouteAsset[];
  readonly preAnimationTimeoutMs: number;
  readonly loadingDelayMs: number;
  readonly hookRegistries: readonly TransitionHooks[];
  readonly onPhaseChange: (phase: TransitionPhase) => void;
  readonly loadRoute: (signal: AbortSignal) => Promise<unknown>;
  readonly prepareExtra?: (ctx: TransitionContext) => Promise<void> | void;
  readonly commitSync: (data: unknown, ctx: TransitionContext) => void;
  readonly finalizeVisuals?: (ctx: TransitionContext) => void;
}

interface ViewTransitionHandle {
  readonly updateCallbackDone?: Promise<unknown>;
  readonly ready?: Promise<unknown>;
  readonly finished?: Promise<unknown>;
  skipTransition?(): void;
}

interface OwnerRecord {
  readonly owner: string;
  readonly cancel: (reason: string) => void;
}

const VIEW_TRANSITION_OWNER = Symbol.for("@susanbdev/view-transition-owner");
const fallbackDocOwners = new WeakMap<Document, OwnerRecord>();

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function isReducedMotion(doc?: Document): boolean {
  const win = doc?.defaultView;
  if (!win || typeof win.matchMedia !== "function") return false;
  try {
    return win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function readOwner(doc: Document): OwnerRecord | undefined {
  const prop = (doc as unknown as Record<symbol, OwnerRecord | undefined>)[VIEW_TRANSITION_OWNER];
  return prop ?? fallbackDocOwners.get(doc);
}

function writeOwner(doc: Document, record: OwnerRecord | undefined): void {
  try {
    const carrier = doc as unknown as Record<symbol, OwnerRecord | undefined>;
    if (record) {
      carrier[VIEW_TRANSITION_OWNER] = record;
    } else {
      delete carrier[VIEW_TRANSITION_OWNER];
    }
  } catch {
    // Non-extensible document mock fallback
  }
  if (record) {
    fallbackDocOwners.set(doc, record);
  } else {
    fallbackDocOwners.delete(doc);
  }
}

function claimOwner(doc: Document | undefined, record: OwnerRecord): () => void {
  if (!doc) return () => {};
  const existing = readOwner(doc);
  if (existing && existing !== record) {
    try {
      existing.cancel("superseded");
    } catch {
      // Isolate prior owner cancellation errors
    }
  }
  writeOwner(doc, record);
  return () => {
    if (readOwner(doc) === record) {
      writeOwner(doc, undefined);
    }
  };
}

function setLoadingAttr(
  trigger: Element | null,
  root: Element | null,
  active: boolean
): void {
  for (const el of [trigger, root]) {
    if (!el || typeof el.setAttribute !== "function") continue;
    if (active) {
      el.setAttribute("data-vui-nav-state", "loading");
    } else {
      el.removeAttribute("data-vui-nav-state");
    }
  }
}

function setTransitionAttrs(
  doc: Document | undefined,
  root: Element | null,
  trigger: Element | null,
  transition: string | undefined,
  direction: HistoryDirection
): void {
  const token = transition && transition !== "none" ? transition : direction;
  const host = doc?.documentElement ?? root;
  if (host && typeof host.setAttribute === "function") {
    host.setAttribute("data-vui-transition", token);
  }
  if (token === "morph" && trigger && typeof trigger.setAttribute === "function") {
    trigger.setAttribute("data-vui-morph", "active");
  }
}

function clearTransitionAttrs(
  doc: Document | undefined,
  root: Element | null,
  trigger: Element | null
): void {
  const host = doc?.documentElement ?? root;
  if (host && typeof host.removeAttribute === "function") {
    host.removeAttribute("data-vui-transition");
  }
  if (trigger && typeof trigger.removeAttribute === "function") {
    trigger.removeAttribute("data-vui-morph");
  }
}

async function runHookGroup(
  name: TransitionHookName,
  registries: readonly TransitionHooks[],
  ctx: TransitionContext,
  options: { readonly isolateErrors: boolean }
): Promise<void> {
  for (const entry of registries) {
    const fn = entry[name];
    if (typeof fn !== "function") continue;
    try {
      await fn(ctx);
    } catch (err) {
      if (!options.isolateErrors) throw err;
    }
  }
}

export async function runTransitionPipeline(
  input: PipelineInput
): Promise<TransitionResult> {
  const startTime = nowMs();
  const { signal } = input.controller;
  let routeData: unknown = undefined;
  let outcome: TransitionOutcome | undefined;
  let animationOutcome: AnimationOutcome = "unsupported";
  let redirectTarget: RedirectDirective | undefined;
  let capturedError: unknown = undefined;
  let cancelled = false;
  let superseded = false;
  let activeVtHandle: ViewTransitionHandle | null = null;

  let routeStartFired = false;
  let routeEndFired = false;
  let preAnimStartFired = false;
  let preAnimEndFired = false;
  let animStartFired = false;
  let animEndFired = false;
  let loadingTimer: ReturnType<typeof setTimeout> | undefined;

  const ctx: TransitionContext = {
    get navigationId() {
      return input.navigationId;
    },
    get from() {
      return input.from;
    },
    get to() {
      return input.to;
    },
    get match() {
      return input.match;
    },
    get direction() {
      return input.direction;
    },
    get transition() {
      return input.transition;
    },
    get signal() {
      return signal;
    },
    get trigger() {
      return input.trigger;
    },
    get root() {
      return input.root;
    },
    get data() {
      return routeData;
    },
    get outcome() {
      return outcome;
    },
    get animationOutcome() {
      return animationOutcome;
    },
    get error() {
      return capturedError;
    },
    get durationMs() {
      return Math.max(0, nowMs() - startTime);
    },
    redirect(url: string, opts?: { readonly replace?: boolean }) {
      redirectTarget = { url, replace: opts?.replace ?? true };
      input.controller.abort("redirect");
    },
    cancel() {
      cancelled = true;
      input.controller.abort("cancel");
    }
  };

  function checkAbortedOutcome(): TransitionOutcome | null {
    if (redirectTarget) return "redirected";
    if (cancelled) return "cancelled";
    if (superseded || signal.aborted) return "superseded";
    return null;
  }

  const releaseOwner = claimOwner(input.doc, {
    owner: "router",
    cancel: () => {
      superseded = true;
      if (!signal.aborted) {
        input.controller.abort("superseded");
      }
      try {
        activeVtHandle?.skipTransition?.();
      } catch {
        // Ignore skipTransition errors from host DOM
      }
    }
  });

  async function ensureClosedPairs(
    finalOutcome: TransitionOutcome,
    finalAnimOutcome: AnimationOutcome,
    err?: unknown
  ): Promise<TransitionResult> {
    if (loadingTimer !== undefined) {
      clearTimeout(loadingTimer);
      loadingTimer = undefined;
    }
    setLoadingAttr(input.trigger, input.root, false);
    outcome = finalOutcome;
    animationOutcome = finalAnimOutcome;
    if (err !== undefined) capturedError = err;

    if (preAnimStartFired && !preAnimEndFired) {
      preAnimEndFired = true;
      await runHookGroup("onPreAnimationTransitionEnd", input.hookRegistries, ctx, {
        isolateErrors: true
      });
    }
    if (animStartFired && !animEndFired) {
      animEndFired = true;
      await runHookGroup("onTransitionAnimationEnd", input.hookRegistries, ctx, {
        isolateErrors: true
      });
    }
    clearTransitionAttrs(input.doc, input.root, input.trigger);
    try {
      input.finalizeVisuals?.(ctx);
    } catch {
      // Keep teardown resilient
    }
    if (routeStartFired && !routeEndFired) {
      routeEndFired = true;
      await runHookGroup("onRouteTransitionEnd", input.hookRegistries, ctx, {
        isolateErrors: true
      });
    }
    releaseOwner();
    input.onPhaseChange("idle");
    return {
      outcome: finalOutcome,
      animationOutcome: finalAnimOutcome,
      redirect: redirectTarget,
      error: capturedError,
      data: routeData,
      durationMs: Math.max(0, nowMs() - startTime)
    };
  }

  try {
    // Phase 1: onRouteTransitionStart + async loader + asset preload
    input.onPhaseChange("loading");
    routeStartFired = true;
    await runHookGroup("onRouteTransitionStart", input.hookRegistries, ctx, {
      isolateErrors: false
    });

    const early1 = checkAbortedOutcome();
    if (early1) {
      return await ensureClosedPairs(early1, "skipped");
    }

    if (input.loadingDelayMs >= 0) {
      loadingTimer = setTimeout(() => {
        if (!signal.aborted) {
          setLoadingAttr(input.trigger, input.root, true);
        }
      }, input.loadingDelayMs);
    }

    const preloadPromise =
      input.assets.length > 0
        ? input.assetCache.preload(input.assets, { signal }).catch(() => undefined)
        : Promise.resolve();

    const [loaded] = await Promise.all([input.loadRoute(signal), preloadPromise]);
    routeData = loaded;

    if (loadingTimer !== undefined) {
      clearTimeout(loadingTimer);
      loadingTimer = undefined;
    }
    setLoadingAttr(input.trigger, input.root, false);

    const early2 = checkAbortedOutcome();
    if (early2) {
      return await ensureClosedPairs(early2, "skipped");
    }

    // Phase 2: onPreAnimationTransitionStart -> prep -> onPreAnimationTransitionEnd
    // Always settles strictly BEFORE document.startViewTransition().
    input.onPhaseChange("pre-animating");
    preAnimStartFired = true;
    await runHookGroup("onPreAnimationTransitionStart", input.hookRegistries, ctx, {
      isolateErrors: false
    });

    const early3 = checkAbortedOutcome();
    if (early3) {
      return await ensureClosedPairs(early3, "skipped");
    }

    setTransitionAttrs(
      input.doc,
      input.root,
      input.trigger,
      input.transition,
      input.direction
    );

    if (input.assets.length > 0) {
      await input.assetCache
        .prepare(input.assets, {
          signal,
          timeoutMs: input.preAnimationTimeoutMs
        })
        .catch(() => undefined);
    }
    if (input.prepareExtra) {
      await input.prepareExtra(ctx);
    }

    preAnimEndFired = true;
    await runHookGroup("onPreAnimationTransitionEnd", input.hookRegistries, ctx, {
      isolateErrors: false
    });

    const early4 = checkAbortedOutcome();
    if (early4) {
      return await ensureClosedPairs(early4, "skipped");
    }

    // Phase 3: Atomic synchronous DOM commit + View Transition animation hooks
    const doc = input.doc;
    const startVt = (
      doc as unknown as {
        readonly startViewTransition?: (
          arg:
            | (() => void)
            | { readonly update: () => void; readonly types?: readonly string[] }
        ) => ViewTransitionHandle;
      } | undefined
    )?.startViewTransition;

    const skipMotion =
      input.transition === "none" ||
      !doc ||
      typeof startVt !== "function" ||
      isReducedMotion(doc);

    if (skipMotion) {
      const animStatus: AnimationOutcome =
        input.transition === "none"
          ? "skipped"
          : !doc || typeof startVt !== "function"
            ? "unsupported"
            : "reduced-motion";
      input.commitSync(routeData, ctx);
      return await ensureClosedPairs("completed", animStatus);
    }

    input.onPhaseChange("animating");
    const vtToken =
      input.transition && input.transition !== "none"
        ? input.transition
        : input.direction;
    const vtTypes = [vtToken];

    let vtHandle: ViewTransitionHandle;
    try {
      vtHandle = startVt.call(doc, {
        update: () => {
          input.commitSync(routeData, ctx);
        },
        types: vtTypes
      });
    } catch {
      vtHandle = startVt.call(doc, () => {
        input.commitSync(routeData, ctx);
      });
    }
    activeVtHandle = vtHandle;

    vtHandle.updateCallbackDone?.catch(() => undefined);
    vtHandle.ready?.catch(() => undefined);
    vtHandle.finished?.catch(() => undefined);

    if (vtHandle.ready) {
      try {
        await vtHandle.ready;
      } catch {
        // Ready rejects when skipped/superseded
      }
    }

    const abortDuringReady = checkAbortedOutcome();
    if (abortDuringReady) {
      return await ensureClosedPairs(abortDuringReady, "superseded");
    }

    animStartFired = true;
    await runHookGroup("onTransitionAnimationStart", input.hookRegistries, ctx, {
      isolateErrors: true
    });

    if (vtHandle.finished) {
      try {
        await vtHandle.finished;
      } catch {
        // Finished rejects if transition skipped mid-flight
      }
    }

    const finalOut = checkAbortedOutcome() ?? "completed";
    const finalAnim: AnimationOutcome =
      finalOut === "superseded" || finalOut === "cancelled"
        ? "superseded"
        : "completed";
    outcome = finalOut;
    animationOutcome = finalAnim;

    animEndFired = true;
    await runHookGroup("onTransitionAnimationEnd", input.hookRegistries, ctx, {
      isolateErrors: true
    });

    return await ensureClosedPairs(finalOut, finalAnim);
  } catch (err) {
    const abortedOut = checkAbortedOutcome();
    if (abortedOut) {
      return await ensureClosedPairs(abortedOut, "skipped");
    }
    return await ensureClosedPairs("error", "skipped", err);
  }
}

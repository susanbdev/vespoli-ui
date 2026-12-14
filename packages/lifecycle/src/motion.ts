import { useCallback, useRef } from "react";
import { useCommitEffect } from "./commit.ts";
import {
  invokeSafeCallback,
  mintLifecycleId,
  nowMonotonic
} from "./types.ts";
import type { MotionLifecycleEvent, MotionOutcome } from "./types.ts";

export interface MotionCallbacks {
  readonly onTransitionStart?: (event: MotionLifecycleEvent) => void;
  readonly onTransitionReady?: (event: MotionLifecycleEvent) => void;
  readonly onTransitionEnd?: (event: MotionLifecycleEvent) => void;
  readonly onTransitionCancel?: (event: MotionLifecycleEvent) => void;
}

export interface MotionLifecycleOptions {
  readonly doc?: Document;
  readonly recipe?: string;
  readonly types?: readonly string[];
}

interface NativeVtHandle {
  readonly updateCallbackDone?: Promise<unknown>;
  readonly ready?: Promise<unknown>;
  readonly finished: Promise<unknown>;
  skipTransition?(): void;
}

type VtStartFn = (
  arg: (() => void) | { update: () => void; types?: readonly string[] }
) => NativeVtHandle;

const VIEW_TRANSITION_OWNER = Symbol.for("@susanbdev/view-transition-owner");

interface SharedOwnerRecord {
  readonly owner: string;
  readonly cancel: (reason: string) => void;
}

const activeByDoc = new WeakMap<
  Document,
  { handle: NativeVtHandle; supersede: () => void; shared: SharedOwnerRecord }
>();

function readSharedOwner(doc: Document): SharedOwnerRecord | undefined {
  return (doc as unknown as Record<symbol, SharedOwnerRecord | undefined>)[VIEW_TRANSITION_OWNER];
}

function writeSharedOwner(doc: Document, record: SharedOwnerRecord | undefined): void {
  try {
    const carrier = doc as unknown as Record<symbol, SharedOwnerRecord | undefined>;
    if (record) {
      carrier[VIEW_TRANSITION_OWNER] = record;
    } else {
      delete carrier[VIEW_TRANSITION_OWNER];
    }
  } catch {
    // Non-extensible document mock fallback
  }
}

function isReducedMotionPreferred(doc: Document): boolean {
  const win = doc.defaultView;
  if (!win || typeof win.matchMedia !== "function") return false;
  return win.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export async function runMotionLifecycle(
  updateFn: () => unknown,
  callbacks: MotionCallbacks = {},
  options: MotionLifecycleOptions = {}
): Promise<MotionLifecycleEvent> {
  const id = mintLifecycleId("motion");
  const startMs = nowMonotonic();
  const recipe = options.recipe;

  invokeSafeCallback(callbacks.onTransitionStart, {
    id,
    kind: "transition-start",
    source: "view-transition",
    timestampMs: startMs,
    recipe
  });

  const doc =
    options.doc ?? (typeof document !== "undefined" ? document : undefined);
  const startVt = (
    doc as unknown as { startViewTransition?: VtStartFn } | undefined
  )?.startViewTransition;

  if (!doc || typeof startVt !== "function") {
    updateFn();
    const endMs = nowMonotonic();
    const ev: MotionLifecycleEvent = {
      id,
      kind: "transition-cancel",
      source: "view-transition",
      timestampMs: endMs,
      durationMs: Math.max(0, endMs - startMs),
      outcome: "unsupported",
      reason: !doc ? "no-document" : "view-transitions-unsupported",
      recipe
    };
    invokeSafeCallback(callbacks.onTransitionCancel, ev);
    return ev;
  }

  if (isReducedMotionPreferred(doc)) {
    updateFn();
    const endMs = nowMonotonic();
    const ev: MotionLifecycleEvent = {
      id,
      kind: "transition-end",
      source: "view-transition",
      timestampMs: endMs,
      durationMs: Math.max(0, endMs - startMs),
      outcome: "reduced-motion",
      reason: "prefers-reduced-motion",
      recipe
    };
    invokeSafeCallback(callbacks.onTransitionEnd, ev);
    return ev;
  }

  const existing = activeByDoc.get(doc);
  if (existing) {
    existing.supersede();
    existing.handle.skipTransition?.();
    activeByDoc.delete(doc);
  }
  const externalOwner = readSharedOwner(doc);
  if (externalOwner && externalOwner !== existing?.shared) {
    try {
      externalOwner.cancel("superseded");
    } catch {
      // Isolate prior owner cancellation errors
    }
  }

  let superseded = false;
  let skippedOrFailedReason: string | undefined;
  let readyResolved = false;

  const runSyncUpdate = () => {
    const ret = updateFn();
    // Enforce synchronous DOM update inside View Transition callback (never await network promises!)
    if (
      ret !== null &&
      typeof ret === "object" &&
      typeof (ret as { then?: unknown }).then === "function"
    ) {
      skippedOrFailedReason = "async-update-callback-prohibited";
    }
  };

  let handle: NativeVtHandle;
  try {
    if (options.types && options.types.length > 0) {
      handle = startVt.call(doc, {
        update: runSyncUpdate,
        types: options.types
      });
    } else {
      handle = startVt.call(doc, runSyncUpdate);
    }
  } catch {
    handle = startVt.call(doc, runSyncUpdate);
  }

  const shared: SharedOwnerRecord = {
    owner: "lifecycle",
    cancel() {
      superseded = true;
      handle.skipTransition?.();
    }
  };
  const entry = {
    handle,
    shared,
    supersede() {
      superseded = true;
    }
  };
  activeByDoc.set(doc, entry);
  writeSharedOwner(doc, shared);

  if (skippedOrFailedReason) {
    handle.skipTransition?.();
  }

  // Prevent V8 unhandledrejection if handle.finished rejects while awaiting handle.ready
  handle.ready?.catch(() => undefined);
  (handle as { updateCallbackDone?: Promise<unknown> }).updateCallbackDone?.catch(
    () => undefined
  );
  handle.finished?.catch(() => undefined);

  if (handle.ready) {
    try {
      await handle.ready;
      if (!superseded && !skippedOrFailedReason) {
        readyResolved = true;
        invokeSafeCallback(callbacks.onTransitionReady, {
          id,
          kind: "transition-ready",
          source: "view-transition",
          timestampMs: nowMonotonic(),
          recipe
        });
      }
    } catch (err) {
      if (!skippedOrFailedReason) {
        skippedOrFailedReason =
          err instanceof Error ? err.message : "transition-skipped";
      }
    }
  } else if (!superseded && !skippedOrFailedReason) {
    // Minimal mock ViewTransition handles without .ready
    readyResolved = true;
    invokeSafeCallback(callbacks.onTransitionReady, {
      id,
      kind: "transition-ready",
      source: "view-transition",
      timestampMs: nowMonotonic(),
      recipe
    });
  }

  let finishRejected = false;
  try {
    await handle.finished;
  } catch (err) {
    finishRejected = true;
    if (!skippedOrFailedReason) {
      skippedOrFailedReason =
        err instanceof Error ? err.message : "transition-aborted";
    }
  } finally {
    if (activeByDoc.get(doc) === entry) {
      activeByDoc.delete(doc);
    }
    if (readSharedOwner(doc) === shared) {
      writeSharedOwner(doc, undefined);
    }
  }

  const endMs = nowMonotonic();
  const durationMs = Math.max(0, endMs - startMs);

  if (superseded || finishRejected || !readyResolved || skippedOrFailedReason) {
    const outcome: MotionOutcome = superseded
      ? "superseded"
      : skippedOrFailedReason === "async-update-callback-prohibited"
        ? "failed"
        : finishRejected
          ? "interrupted"
          : "skipped";
    const cancelEv: MotionLifecycleEvent = {
      id,
      kind: "transition-cancel",
      source: "view-transition",
      timestampMs: endMs,
      durationMs,
      outcome,
      reason: skippedOrFailedReason ?? (superseded ? "superseded" : "skipped"),
      recipe
    };
    invokeSafeCallback(callbacks.onTransitionCancel, cancelEv);
    return cancelEv;
  }

  const endEv: MotionLifecycleEvent = {
    id,
    kind: "transition-end",
    source: "view-transition",
    timestampMs: endMs,
    durationMs,
    outcome: "animated",
    recipe
  };
  invokeSafeCallback(callbacks.onTransitionEnd, endEv);
  return endEv;
}

export function observeCssTransitionElement(
  element: HTMLElement,
  callbacks: MotionCallbacks,
  recipe?: string
): () => void {
  const activeStarts = new Map<string, { id: string; startMs: number }>();

  const onStart = (ev: Event) => {
    const prop = (ev as TransitionEvent).propertyName ?? "all";
    const id = mintLifecycleId("css-motion");
    const startMs = nowMonotonic();
    activeStarts.set(prop, { id, startMs });
    invokeSafeCallback(callbacks.onTransitionStart, {
      id,
      kind: "transition-start",
      source: "css-transition",
      timestampMs: startMs,
      recipe
    });
  };

  const onEnd = (ev: Event) => {
    const prop = (ev as TransitionEvent).propertyName ?? "all";
    const rec = activeStarts.get(prop);
    activeStarts.delete(prop);
    const ts = nowMonotonic();
    invokeSafeCallback(callbacks.onTransitionEnd, {
      id: rec?.id ?? mintLifecycleId("css-motion"),
      kind: "transition-end",
      source: "css-transition",
      timestampMs: ts,
      durationMs: rec ? Math.max(0, ts - rec.startMs) : undefined,
      outcome: "animated",
      recipe
    });
  };

  const onCancel = (ev: Event) => {
    const prop = (ev as TransitionEvent).propertyName ?? "all";
    const rec = activeStarts.get(prop);
    activeStarts.delete(prop);
    const ts = nowMonotonic();
    invokeSafeCallback(callbacks.onTransitionCancel, {
      id: rec?.id ?? mintLifecycleId("css-motion"),
      kind: "transition-cancel",
      source: "css-transition",
      timestampMs: ts,
      durationMs: rec ? Math.max(0, ts - rec.startMs) : undefined,
      outcome: "interrupted",
      reason: "css-transitioncancel",
      recipe
    });
  };

  element.addEventListener("transitionstart", onStart);
  element.addEventListener("transitionend", onEnd);
  element.addEventListener("transitioncancel", onCancel);

  return () => {
    element.removeEventListener("transitionstart", onStart);
    element.removeEventListener("transitionend", onEnd);
    element.removeEventListener("transitioncancel", onCancel);
    activeStarts.clear();
  };
}

export function useMotion(callbacks: MotionCallbacks = {}): {
  readonly transition: (
    updateFn: () => void,
    options?: MotionLifecycleOptions
  ) => Promise<MotionLifecycleEvent>;
  readonly cancel: (doc?: Document) => void;
} {
  const callbacksRef = useRef<MotionCallbacks>(callbacks);
  const mountRef = useRef<symbol | null>(null);

  useCommitEffect(() => {
    callbacksRef.current = callbacks;
  });

  useCommitEffect(() => {
    mountRef.current = Symbol();
    return () => {
      mountRef.current = null;
    };
  }, []);

  const transition = useCallback(
    (updateFn: () => void, options: MotionLifecycleOptions = {}) => {
      const mount = mountRef.current;
      if (mount === null) {
        return Promise.resolve<MotionLifecycleEvent>({
          id: mintLifecycleId("motion"),
          kind: "transition-cancel",
          source: "view-transition",
          timestampMs: nowMonotonic(),
          outcome: "skipped",
          reason: "unmounted",
          recipe: options.recipe
        });
      }
      const ownsMount = () => mountRef.current === mount;
      return runMotionLifecycle(
        () => {
          if (ownsMount()) return updateFn();
        },
        {
          onTransitionStart: (ev) => {
            if (ownsMount()) callbacksRef.current.onTransitionStart?.(ev);
          },
          onTransitionReady: (ev) => {
            if (ownsMount()) callbacksRef.current.onTransitionReady?.(ev);
          },
          onTransitionEnd: (ev) => {
            if (ownsMount()) callbacksRef.current.onTransitionEnd?.(ev);
          },
          onTransitionCancel: (ev) => {
            if (ownsMount()) callbacksRef.current.onTransitionCancel?.(ev);
          }
        },
        options
      );
    },
    []
  );

  const cancel = useCallback((doc?: Document) => {
    const targetDoc =
      doc ?? (typeof document !== "undefined" ? document : undefined);
    if (!targetDoc) return;
    const existing = activeByDoc.get(targetDoc);
    if (existing) {
      existing.supersede();
      existing.handle.skipTransition?.();
      activeByDoc.delete(targetDoc);
    }
  }, []);

  return { transition, cancel };
}

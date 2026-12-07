import { useCallback, useRef } from "react";
import { useCommitEffect } from "./commit.ts";
import {
  invokeSafeCallback,
  mintLifecycleId,
  nowMonotonic
} from "./types.ts";
import type { OperationLifecycleEvent, OperationPhase } from "./types.ts";

export interface OperationCallbacks<TResult = unknown, TError = unknown> {
  readonly onLoadingStart?: (
    event: OperationLifecycleEvent<never, never>
  ) => void;
  readonly onLoadingEnd?: (
    event: OperationLifecycleEvent<never, never>
  ) => void;
  readonly onSuccess?: (
    event: OperationLifecycleEvent<TResult, never>
  ) => void;
  readonly onError?: (event: OperationLifecycleEvent<never, TError>) => void;
  readonly onCancel?: (event: OperationLifecycleEvent<never, never>) => void;
}

export interface OperationOptions {
  readonly id?: string;
  readonly phase?: OperationPhase;
  readonly signal?: AbortSignal;
}

export interface OperationContext {
  readonly operationId: string;
  readonly phase: OperationPhase;
  readonly signal: AbortSignal;
}

export interface OperationHandle<TResult> {
  readonly operationId: string;
  readonly promise: Promise<TResult>;
  cancel(reason?: string): void;
}

export interface UseOperationOptions {
  readonly concurrency?: "supersede" | "parallel";
  readonly defaultPhase?: OperationPhase;
}

function isAbortLikeError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (err && typeof err === "object" && "name" in err) {
    return (err as { name?: unknown }).name === "AbortError";
  }
  return false;
}

export function executeOperation<TResult, TError = unknown>(
  task: (ctx: OperationContext) => Promise<TResult>,
  callbacks: OperationCallbacks<TResult, TError> = {},
  options: OperationOptions = {}
): OperationHandle<TResult> {
  const operationId = options.id ?? mintLifecycleId("op");
  const phase: OperationPhase = options.phase ?? "initial";
  const controller = new AbortController();
  const startMs = nowMonotonic();

  let cancelReason: string | undefined;
  let terminalSettled = false;

  const onExternalAbort = () => {
    cancelReason =
      typeof options.signal?.reason === "string"
        ? options.signal.reason
        : "aborted";
    controller.abort(options.signal?.reason);
  };

  if (options.signal) {
    if (options.signal.aborted) {
      onExternalAbort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  invokeSafeCallback(callbacks.onLoadingStart, {
    id: operationId,
    kind: "loading-start",
    source: "operation",
    phase,
    timestampMs: startMs
  });

  const settleCancel = (reasonText: string) => {
    if (terminalSettled) return;
    terminalSettled = true;
    const endMs = nowMonotonic();
    const durationMs = Math.max(0, endMs - startMs);
    invokeSafeCallback(callbacks.onCancel, {
      id: operationId,
      kind: "cancel",
      source: "operation",
      phase,
      outcome: "cancelled",
      reason: reasonText,
      timestampMs: endMs,
      durationMs
    });
    invokeSafeCallback(callbacks.onLoadingEnd, {
      id: operationId,
      kind: "loading-end",
      source: "operation",
      phase,
      outcome: "cancelled",
      reason: reasonText,
      timestampMs: endMs,
      durationMs
    });
  };

  const promise = (async (): Promise<TResult> => {
    try {
      if (controller.signal.aborted) {
        settleCancel(cancelReason ?? "aborted");
        const abortErr = new Error(cancelReason ?? "Operation cancelled");
        abortErr.name = "AbortError";
        throw abortErr;
      }

      const value = await task({
        operationId,
        phase,
        signal: controller.signal
      });

      if (controller.signal.aborted || terminalSettled) {
        settleCancel(cancelReason ?? "aborted");
        const abortErr = new Error(cancelReason ?? "Operation cancelled");
        abortErr.name = "AbortError";
        throw abortErr;
      }

      terminalSettled = true;
      const endMs = nowMonotonic();
      const durationMs = Math.max(0, endMs - startMs);
      invokeSafeCallback(callbacks.onSuccess, {
        id: operationId,
        kind: "success",
        source: "operation",
        phase,
        outcome: "success",
        timestampMs: endMs,
        durationMs,
        result: value
      });
      invokeSafeCallback(callbacks.onLoadingEnd, {
        id: operationId,
        kind: "loading-end",
        source: "operation",
        phase,
        outcome: "success",
        timestampMs: endMs,
        durationMs
      });
      return value;
    } catch (err) {
      if (isAbortLikeError(err, controller.signal)) {
        settleCancel(cancelReason ?? "aborted");
        throw err;
      }

      if (!terminalSettled) {
        terminalSettled = true;
        const endMs = nowMonotonic();
        const durationMs = Math.max(0, endMs - startMs);
        const reason = err instanceof Error ? err.message : "operation-failed";
        invokeSafeCallback(callbacks.onError, {
          id: operationId,
          kind: "error",
          source: "operation",
          phase,
          outcome: "error",
          reason,
          timestampMs: endMs,
          durationMs,
          error: err as TError
        });
        invokeSafeCallback(callbacks.onLoadingEnd, {
          id: operationId,
          kind: "loading-end",
          source: "operation",
          phase,
          outcome: "error",
          reason,
          timestampMs: endMs,
          durationMs
        });
      }
      throw err;
    } finally {
      options.signal?.removeEventListener("abort", onExternalAbort);
    }
  })();

  return {
    operationId,
    promise,
    cancel(reason = "cancelled") {
      if (terminalSettled) return;
      cancelReason = reason;
      controller.abort(reason);
      settleCancel(reason);
    }
  };
}

export function useOperation<
  TArgs extends readonly unknown[],
  TResult,
  TError = unknown
>(
  fn: (ctx: OperationContext, ...args: TArgs) => Promise<TResult>,
  callbacks: OperationCallbacks<TResult, TError> = {},
  options: UseOperationOptions = {}
): {
  readonly run: (...args: TArgs) => OperationHandle<TResult>;
  readonly runWithPhase: (
    phase: OperationPhase,
    ...args: TArgs
  ) => OperationHandle<TResult>;
  readonly cancelAll: (reason?: string) => void;
} {
  const fnRef = useRef(fn);
  const callbacksRef = useRef(callbacks);
  const activeHandlesRef = useRef<Set<OperationHandle<TResult>> | null>(null);

  useCommitEffect(() => {
    fnRef.current = fn;
    callbacksRef.current = callbacks;
  });

  useCommitEffect(() => {
    const handles = new Set<OperationHandle<TResult>>();
    activeHandlesRef.current = handles;
    return () => {
      // Invalidate the mount before abort listeners or terminal callbacks can run.
      activeHandlesRef.current = null;
      for (const h of handles) {
        h.cancel("unmounted");
      }
      handles.clear();
    };
  }, []);

  const concurrency = options.concurrency ?? "supersede";
  const defaultPhase = options.defaultPhase ?? "initial";

  const runWithPhase = useCallback(
    (phase: OperationPhase, ...args: TArgs): OperationHandle<TResult> => {
      const handles = activeHandlesRef.current;
      const ownsMount = () => handles !== null && activeHandlesRef.current === handles;
      if (handles && concurrency === "supersede") {
        for (const prev of Array.from(handles)) {
          handles.delete(prev);
          prev.cancel("superseded");
        }
      }

      const handle = executeOperation<TResult, TError>(
        (ctx) => {
          if (!ownsMount()) throw new DOMException("unmounted", "AbortError");
          return fnRef.current(ctx, ...args);
        },
        {
          onLoadingStart: (ev) => {
            if (ownsMount()) callbacksRef.current.onLoadingStart?.(ev);
          },
          onLoadingEnd: (ev) => {
            if (ownsMount()) callbacksRef.current.onLoadingEnd?.(ev);
          },
          onSuccess: (ev) => {
            if (ownsMount()) callbacksRef.current.onSuccess?.(ev);
          },
          onError: (ev) => {
            if (ownsMount()) callbacksRef.current.onError?.(ev);
          },
          onCancel: (ev) => {
            if (ownsMount()) callbacksRef.current.onCancel?.(ev);
          }
        },
        { phase }
      );

      if (handles && ownsMount()) handles.add(handle);
      else handle.cancel("unmounted");
      void handle.promise.then(
        () => handles?.delete(handle),
        () => handles?.delete(handle)
      );

      return handle;
    },
    [concurrency]
  );

  const run = useCallback(
    (...args: TArgs): OperationHandle<TResult> =>
      runWithPhase(defaultPhase, ...args),
    [runWithPhase, defaultPhase]
  );

  const cancelAll = useCallback((reason = "cancelled") => {
    const handles = activeHandlesRef.current;
    if (!handles) return;
    for (const h of Array.from(handles)) {
      handles.delete(h);
      h.cancel(reason);
    }
  }, []);

  return { run, runWithPhase, cancelAll };
}

import { useCallback, useEffect, useRef } from "react";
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
  const activeHandlesRef = useRef<Set<OperationHandle<TResult>>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    fnRef.current = fn;
    callbacksRef.current = callbacks;
  });

  useEffect(() => {
    mountedRef.current = true;
    const handles = activeHandlesRef.current;
    return () => {
      mountedRef.current = false;
      for (const h of Array.from(handles)) {
        h.cancel("unmounted");
      }
      handles.clear();
    };
  }, []);

  const concurrency = options.concurrency ?? "supersede";
  const defaultPhase = options.defaultPhase ?? "initial";

  const runWithPhase = useCallback(
    (phase: OperationPhase, ...args: TArgs): OperationHandle<TResult> => {
      if (concurrency === "supersede") {
        for (const prev of Array.from(activeHandlesRef.current)) {
          prev.cancel("superseded");
          activeHandlesRef.current.delete(prev);
        }
      }

      const handle = executeOperation<TResult, TError>(
        (ctx) => fnRef.current(ctx, ...args),
        {
          onLoadingStart: (ev) => {
            if (mountedRef.current) callbacksRef.current.onLoadingStart?.(ev);
          },
          onLoadingEnd: (ev) => {
            if (mountedRef.current) callbacksRef.current.onLoadingEnd?.(ev);
          },
          onSuccess: (ev) => {
            if (mountedRef.current) callbacksRef.current.onSuccess?.(ev);
          },
          onError: (ev) => {
            if (mountedRef.current) callbacksRef.current.onError?.(ev);
          },
          onCancel: (ev) => {
            callbacksRef.current.onCancel?.(ev);
          }
        },
        { phase }
      );

      activeHandlesRef.current.add(handle);
      void handle.promise.then(
        () => activeHandlesRef.current.delete(handle),
        () => activeHandlesRef.current.delete(handle)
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
    for (const h of Array.from(activeHandlesRef.current)) {
      h.cancel(reason);
    }
    activeHandlesRef.current.clear();
  }, []);

  return { run, runWithPhase, cancelAll };
}

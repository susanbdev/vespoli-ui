import { useEffect, useRef } from "react";
import {
  invokeSafeCallback,
  mintLifecycleId,
  nowMonotonic
} from "./types.ts";
import type { PaintEvent } from "./types.ts";

export interface PaintCallbacks {
  readonly onFirstPaint?: (event: PaintEvent) => void;
  readonly onFirstContentfulPaint?: (event: PaintEvent) => void;
  readonly onUnavailable?: (event: PaintEvent) => void;
}

export interface PaintOptions {
  readonly buffered?: boolean;
  readonly enabled?: boolean;
  readonly observerFactory?: typeof PerformanceObserver;
}

export interface PaintSubscription {
  readonly supported: boolean;
  disconnect(): void;
}

export function isPaintObservationSupported(
  observerCtor?: typeof PerformanceObserver
): boolean {
  const Ctor =
    observerCtor ??
    (typeof PerformanceObserver !== "undefined"
      ? PerformanceObserver
      : undefined);
  if (typeof Ctor !== "function") return false;
  const supported = (Ctor as unknown as { supportedEntryTypes?: readonly string[] })
    .supportedEntryTypes;
  if (Array.isArray(supported)) {
    return supported.includes("paint");
  }
  return true;
}

export function observePaint(
  callbacks: PaintCallbacks,
  options: PaintOptions = {}
): PaintSubscription {
  if (options.enabled === false) {
    return { supported: false, disconnect() {} };
  }

  const Ctor =
    options.observerFactory ??
    (typeof PerformanceObserver !== "undefined"
      ? PerformanceObserver
      : undefined);

  if (!Ctor || !isPaintObservationSupported(Ctor)) {
    const unavailableEvent: PaintEvent = {
      id: mintLifecycleId("paint"),
      kind: "paint-unavailable",
      source: "performance-observer",
      availability: "unavailable",
      timestampMs: nowMonotonic(),
      reason:
        typeof window === "undefined"
          ? "server-environment"
          : "paint-timing-unsupported"
    };
    invokeSafeCallback(callbacks.onUnavailable, unavailableEvent);
    return { supported: false, disconnect() {} };
  }

  let disconnected = false;
  let seenFp = false;
  let seenFcp = false;

  const observer = new Ctor((list) => {
    if (disconnected) return;
    const entries = list.getEntries();
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]!;
      if (entry.name === "first-paint" && !seenFp) {
        seenFp = true;
        invokeSafeCallback(callbacks.onFirstPaint, {
          id: mintLifecycleId("fp"),
          kind: "first-paint",
          source: "performance-observer",
          availability: "observed",
          timestampMs: nowMonotonic(),
          startTimeMs: entry.startTime,
          durationMs: entry.duration
        });
      } else if (entry.name === "first-contentful-paint" && !seenFcp) {
        seenFcp = true;
        invokeSafeCallback(callbacks.onFirstContentfulPaint, {
          id: mintLifecycleId("fcp"),
          kind: "first-contentful-paint",
          source: "performance-observer",
          availability: "observed",
          timestampMs: nowMonotonic(),
          startTimeMs: entry.startTime,
          durationMs: entry.duration
        });
      }
    }
  });

  try {
    observer.observe({
      type: "paint",
      buffered: options.buffered ?? true
    } as PerformanceObserverInit);
  } catch {
    try {
      observer.observe({ entryTypes: ["paint"] });
    } catch {
      invokeSafeCallback(callbacks.onUnavailable, {
        id: mintLifecycleId("paint"),
        kind: "paint-unavailable",
        source: "performance-observer",
        availability: "unavailable",
        timestampMs: nowMonotonic(),
        reason: "observer-registration-failed"
      });
      return { supported: false, disconnect() {} };
    }
  }

  return {
    supported: true,
    disconnect() {
      if (disconnected) return;
      disconnected = true;
      observer.disconnect();
    }
  };
}

export function usePaint(
  callbacks: PaintCallbacks,
  options: PaintOptions = {}
): { readonly supported: boolean } {
  const callbacksRef = useRef<PaintCallbacks>(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  });

  const enabled = options.enabled ?? true;
  const buffered = options.buffered ?? true;
  const factory = options.observerFactory;

  useEffect(() => {
    if (!enabled) return undefined;
    const sub = observePaint(
      {
        onFirstPaint: (ev) => callbacksRef.current.onFirstPaint?.(ev),
        onFirstContentfulPaint: (ev) =>
          callbacksRef.current.onFirstContentfulPaint?.(ev),
        onUnavailable: (ev) => callbacksRef.current.onUnavailable?.(ev)
      },
      { buffered, enabled, observerFactory: factory }
    );
    return () => {
      sub.disconnect();
    };
  }, [enabled, buffered, factory]);

  return {
    supported: isPaintObservationSupported(factory)
  };
}

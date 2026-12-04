import { useEffect, useRef } from "react";
import type { ProfilerOnRenderCallback } from "react";
import {
  invokeSafeCallback,
  mintLifecycleId,
  nowMonotonic
} from "./types.ts";
import type { RenderCommitEvent } from "./types.ts";

export interface RenderCallbacks {
  readonly onFirstCommit?: (event: RenderCommitEvent) => void;
  readonly onCommit?: (event: RenderCommitEvent) => void;
  /**
   * Documented committed-update alias: fires on committed updates after the initial mount commit.
   */
  readonly onRerender?: (event: RenderCommitEvent) => void;
}

export interface RenderOptions {
  readonly id?: string;
  readonly enabled?: boolean;
}

export function useRender(
  callbacks: RenderCallbacks,
  options: RenderOptions = {}
): void {
  const callbacksRef = useRef<RenderCallbacks>(callbacks);
  const commitCountRef = useRef(0);
  const instanceIdRef = useRef<string | null>(null);
  if (instanceIdRef.current === null) {
    instanceIdRef.current = options.id ?? mintLifecycleId("render");
  }

  useEffect(() => {
    callbacksRef.current = callbacks;
  });

  const enabled = options.enabled ?? true;

  useEffect(() => {
    if (!enabled) return;
    commitCountRef.current += 1;
    const count = commitCountRef.current;
    const id = instanceIdRef.current!;
    const ts = nowMonotonic();

    if (count === 1) {
      const firstEv: RenderCommitEvent = {
        id,
        kind: "first-commit",
        source: "react-commit",
        commitCount: 1,
        profilerAvailable: false,
        phase: "mount",
        timestampMs: ts
      };
      invokeSafeCallback(callbacksRef.current.onFirstCommit, firstEv);
      invokeSafeCallback(callbacksRef.current.onCommit, {
        ...firstEv,
        kind: "commit"
      });
    } else {
      const commitEv: RenderCommitEvent = {
        id,
        kind: "commit",
        source: "react-commit",
        commitCount: count,
        profilerAvailable: false,
        phase: "update",
        timestampMs: ts
      };
      invokeSafeCallback(callbacksRef.current.onCommit, commitEv);
      invokeSafeCallback(callbacksRef.current.onRerender, {
        ...commitEv,
        kind: "rerender"
      });
    }
  });
}

export function createRenderProfiler(
  id: string,
  callbacks: RenderCallbacks
): {
  readonly id: string;
  readonly onRender: ProfilerOnRenderCallback;
} {
  let count = 0;
  const onRender: ProfilerOnRenderCallback = (
    profilerId,
    phase,
    actualDuration,
    baseDuration,
    _startTime,
    commitTime
  ) => {
    count += 1;
    const hasTimings =
      typeof actualDuration === "number" && Number.isFinite(actualDuration);
    const ts =
      typeof commitTime === "number" && Number.isFinite(commitTime)
        ? commitTime
        : nowMonotonic();

    const baseEvent: RenderCommitEvent = {
      id: profilerId || id,
      kind: count === 1 ? "first-commit" : "commit",
      source: "react-profiler",
      commitCount: count,
      profilerAvailable: hasTimings,
      phase,
      timestampMs: ts,
      durationMs: hasTimings ? actualDuration : undefined,
      actualDurationMs: hasTimings ? actualDuration : undefined,
      baseDurationMs:
        typeof baseDuration === "number" && Number.isFinite(baseDuration)
          ? baseDuration
          : undefined
    };

    if (count === 1) {
      invokeSafeCallback(callbacks.onFirstCommit, baseEvent);
      invokeSafeCallback(callbacks.onCommit, { ...baseEvent, kind: "commit" });
    } else {
      invokeSafeCallback(callbacks.onCommit, baseEvent);
      invokeSafeCallback(callbacks.onRerender, {
        ...baseEvent,
        kind: "rerender"
      });
    }
  };

  return { id, onRender };
}

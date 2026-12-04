export type ObservationSource =
  | "performance-observer"
  | "react-commit"
  | "react-profiler"
  | "view-transition"
  | "css-transition"
  | "operation";

export type ObservationAvailability = "observed" | "unavailable";

export type MotionOutcome =
  | "animated"
  | "reduced-motion"
  | "unsupported"
  | "skipped"
  | "superseded"
  | "interrupted"
  | "failed";

export type OperationOutcome = "success" | "error" | "cancelled";

export type OperationPhase = "initial" | "refresh" | "retry";

export interface LifecycleEventBase {
  readonly id: string;
  readonly kind: string;
  readonly source: ObservationSource;
  readonly timestampMs: number;
  readonly durationMs?: number;
}

export interface PaintEvent extends LifecycleEventBase {
  readonly kind: "first-paint" | "first-contentful-paint" | "paint-unavailable";
  readonly source: "performance-observer";
  readonly availability: ObservationAvailability;
  readonly startTimeMs?: number;
  readonly reason?: string;
}

export interface RenderCommitEvent extends LifecycleEventBase {
  readonly kind: "first-commit" | "commit" | "rerender";
  readonly source: "react-commit" | "react-profiler";
  readonly commitCount: number;
  readonly profilerAvailable: boolean;
  readonly phase?: "mount" | "update" | "nested-update";
  readonly actualDurationMs?: number;
  readonly baseDurationMs?: number;
}

export interface MotionLifecycleEvent extends LifecycleEventBase {
  readonly kind:
    | "transition-start"
    | "transition-ready"
    | "transition-end"
    | "transition-cancel";
  readonly source: "view-transition" | "css-transition";
  readonly outcome?: MotionOutcome;
  readonly reason?: string;
  readonly recipe?: string;
}

export interface OperationLifecycleEvent<TResult = void, TError = unknown>
  extends LifecycleEventBase {
  readonly kind:
    | "loading-start"
    | "loading-end"
    | "success"
    | "error"
    | "cancel";
  readonly source: "operation";
  readonly phase: OperationPhase;
  readonly outcome?: OperationOutcome;
  readonly reason?: string;
  readonly result?: TResult;
  readonly error?: TError;
}

export const LIFECYCLE_SCHEMA_VERSION = 1 as const;

let nextSeq = 0;

export function mintLifecycleId(prefix: string): string {
  nextSeq += 1;
  return `${prefix}-${nextSeq}`;
}

export function nowMonotonic(): number {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    return performance.now();
  }
  return Date.now();
}

export function invokeSafeCallback<TEvent>(
  callback: ((event: TEvent) => void) | undefined,
  event: TEvent
): void {
  if (typeof callback !== "function") return;
  try {
    callback(event);
  } catch {
    // Observer failures are strictly isolated from application operation outcomes.
  }
}

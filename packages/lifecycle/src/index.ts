export interface LifecycleEventBase {
  readonly id: string;
  readonly kind: string;
  readonly source: "performance-observer" | "react-commit" | "react-profiler" | "view-transition" | "css-transition" | "operation";
  readonly timestampMs: number;
  readonly durationMs?: number;
}

export const LIFECYCLE_SCHEMA_VERSION = 1 as const;

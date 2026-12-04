export {
  LIFECYCLE_SCHEMA_VERSION,
  invokeSafeCallback,
  mintLifecycleId,
  nowMonotonic
} from "./types.ts";
export type {
  LifecycleEventBase,
  MotionLifecycleEvent,
  MotionOutcome,
  ObservationAvailability,
  ObservationSource,
  OperationLifecycleEvent,
  OperationOutcome,
  OperationPhase,
  PaintEvent,
  RenderCommitEvent
} from "./types.ts";

export {
  isPaintObservationSupported,
  observePaint,
  usePaint
} from "./paint.ts";
export type {
  PaintCallbacks,
  PaintOptions,
  PaintSubscription
} from "./paint.ts";

export { createRenderProfiler, useRender } from "./render.ts";
export type { RenderCallbacks, RenderOptions } from "./render.ts";

export {
  observeCssTransitionElement,
  runMotionLifecycle,
  useMotion
} from "./motion.ts";
export type {
  MotionCallbacks,
  MotionLifecycleOptions
} from "./motion.ts";

export { executeOperation, useOperation } from "./operation.ts";
export type {
  OperationCallbacks,
  OperationContext,
  OperationHandle,
  OperationOptions,
  UseOperationOptions
} from "./operation.ts";

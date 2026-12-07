export type MorphDirection = "left" | "right" | "up" | "down" | "iris";

export type MotionRecipe =
  | "morph"
  | "expand"
  | "collapse"
  | "aperture"
  | "resolve"
  | "reject"
  | "advance"
  | "flow"
  | "reorder"
  | "depth"
  | "loading"
  | "error"
  | "continuity";

export type AsyncSettlement = "resolve" | "reject" | "cancel";

export interface TransitionOptions {
  readonly direction?: MorphDirection;
  readonly recipe?: MotionRecipe;
  readonly doc?: Document;
  readonly target?: HTMLElement | null;
  readonly slot?: number;
}

interface TransitionHandle {
  readonly finished: Promise<unknown>;
  readonly ready?: Promise<unknown>;
  readonly updateCallbackDone?: Promise<unknown>;
  skipTransition?(): void;
}

type TransitionRunner = (
  arg: (() => void) | { update: () => void; types?: readonly string[] }
) => TransitionHandle;

const INTERACTIVE_SELECTOR =
  "button, a, summary, tr[data-row-key], li[role='option'], [data-vui-interactive]";

// Law 1 & Law 7: Sole permitted Document-scoped WeakMaps for passive origin tracking, active transitions & slot leases.
const documentOrigins = new WeakMap<Document, WeakRef<HTMLElement>>();
const attachedDocuments = new WeakSet<Document>();
const containerOrigins = new WeakMap<HTMLElement, WeakRef<HTMLElement>>();
const activeHandles = new WeakMap<Document, TransitionHandle>();
const documentGenerations = new WeakMap<Document, number>();
const documentSlotOwners = new WeakMap<Document, Array<WeakRef<HTMLElement> | undefined>>();

const RECIPE_TO_VT_TYPE: Readonly<Record<MotionRecipe, string>> = Object.freeze({
  __proto__: null,
  morph: "expand",
  expand: "expand",
  collapse: "collapse",
  aperture: "aperture",
  resolve: "resolve",
  reject: "reject",
  advance: "left",
  flow: "up",
  reorder: "expand",
  depth: "up",
  loading: "expand",
  error: "reject",
  continuity: "continuity"
} as unknown as Record<MotionRecipe, string>);

export function trackOrigin(doc?: Document): void {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc || attachedDocuments.has(targetDoc)) return;
  attachedDocuments.add(targetDoc);

  const captureTrigger = (event: Event) => {
    if (event.type === "keydown") {
      const key = (event as KeyboardEvent).key;
      if (key !== "Enter" && key !== " ") return;
    }
    const rawTarget = event.target as {
      closest?: (s: string) => HTMLElement | null;
    } | null;
    if (!rawTarget || typeof rawTarget.closest !== "function") return;
    const trigger = rawTarget.closest(INTERACTIVE_SELECTOR);
    if (trigger) {
      documentOrigins.set(targetDoc, new WeakRef(trigger));
    }
  };

  targetDoc.addEventListener("pointerdown", captureTrigger, {
    capture: true,
    passive: true
  });
  targetDoc.addEventListener("keydown", captureTrigger, {
    capture: true,
    passive: true
  });
}

export function recordOrigin(doc: Document, trigger: HTMLElement): void {
  documentOrigins.set(doc, new WeakRef(trigger));
}

export function readOrigin(doc?: Document): HTMLElement | null {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc) return null;
  const ref = documentOrigins.get(targetDoc);
  const el = ref?.deref() ?? null;
  if (el && "isConnected" in el && el.isConnected === false) {
    return null;
  }
  return el;
}

export function clearOrigin(doc?: Document): void {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc) return;
  documentOrigins.delete(targetDoc);
  scrubMorphTokens(targetDoc);
}

export function restoreOriginFocus(
  doc?: Document,
  fallback?: HTMLElement | null
): boolean {
  const origin = readOrigin(doc);
  const candidate = origin ?? fallback ?? null;
  if (candidate && typeof candidate.focus === "function") {
    candidate.focus();
    return true;
  }
  return false;
}

export function allocateTransitionSlot(
  doc: Document,
  element: HTMLElement
): number | null {
  let owners = documentSlotOwners.get(doc);
  if (!owners) {
    owners = Array.from({ length: 8 });
    documentSlotOwners.set(doc, owners);
  }

  const existing = owners.findIndex((owner) => owner?.deref() === element);
  const slot = existing >= 0 ? existing : owners.findIndex((owner) => !owner?.deref());
  if (slot < 0) return null;

  owners[slot] = new WeakRef(element);
  element.setAttribute("data-vui-vt", `slot-${slot}`);
  return slot;
}

export function releaseTransitionSlot(
  doc: Document,
  element: HTMLElement,
  slot: number | null
): void {
  const owners = documentSlotOwners.get(doc);
  if (slot === null || !owners || owners[slot]?.deref() !== element) return;

  owners[slot] = undefined;
  if (element.getAttribute("data-vui-vt") === `slot-${slot}`) {
    element.removeAttribute("data-vui-vt");
  }
}

export function cancelActiveTransition(doc?: Document): boolean {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc) return false;
  const current = activeHandles.get(targetDoc);
  if (current) {
    activeHandles.delete(targetDoc);
    current.skipTransition?.();
    scrubMorphTokens(targetDoc);
    return true;
  }
  return false;
}

function prefersReducedMotion(doc: Document): boolean {
  const win = doc.defaultView;
  if (!win || typeof win.matchMedia !== "function") return false;
  return win.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scrubMorphTokens(doc: Document): void {
  if (typeof doc.querySelectorAll !== "function") return;
  const active = doc.querySelectorAll("[data-vui-morph], [data-vui-morph-hidden]");
  for (let i = 0; i < active.length; i += 1) {
    const node = active[i] as HTMLElement | undefined;
    node?.removeAttribute("data-vui-morph");
    node?.removeAttribute("data-vui-morph-hidden");
  }
}

export function transitionTo(
  updateFn: () => void,
  options: TransitionOptions = {}
): Promise<void> {
  const doc =
    options.doc ?? (typeof document !== "undefined" ? document : undefined);
  const startVt = (
    doc as unknown as { startViewTransition?: TransitionRunner } | undefined
  )?.startViewTransition;

  if (!doc || typeof startVt !== "function" || prefersReducedMotion(doc)) {
    updateFn();
    return Promise.resolve();
  }

  const nextGen = (documentGenerations.get(doc) ?? 0) + 1;
  documentGenerations.set(doc, nextGen);

  // Supersede any in-flight transition cleanly so identities never collide
  const prevHandle = activeHandles.get(doc);
  if (prevHandle) {
    prevHandle.skipTransition?.();
    activeHandles.delete(doc);
  }
  scrubMorphTokens(doc);

  const origin = readOrigin(doc);
  if (origin) {
    origin.setAttribute("data-vui-morph", "active");
  }

  const runUpdate = () => {
    if (origin) {
      origin.removeAttribute("data-vui-morph");
      origin.setAttribute("data-vui-morph-hidden", "true");
    }
    updateFn();
    const dest =
      options.target ??
      (typeof doc.querySelector === "function"
        ? (doc.querySelector("[data-vui-morph-target]") as HTMLElement | null)
        : null);
    if (dest) {
      dest.setAttribute("data-vui-morph", "active");
      if (options.recipe) {
        dest.setAttribute("data-vui-recipe", options.recipe);
      }
      if (origin) {
        containerOrigins.set(dest, new WeakRef(origin));
      }
    }
  };

  const vtType =
    options.direction ??
    (options.recipe && Object.hasOwn(RECIPE_TO_VT_TYPE, options.recipe)
      ? RECIPE_TO_VT_TYPE[options.recipe]
      : undefined);

  let handle: TransitionHandle;
  try {
    if (vtType) {
      handle = startVt.call(doc, {
        update: runUpdate,
        types: [vtType]
      });
    } else {
      handle = startVt.call(doc, runUpdate);
    }
  } catch {
    handle = startVt.call(doc, runUpdate);
  }

  const guardVtPromises = (vtHandle: unknown): void => {
    const h = vtHandle as
      | {
          ready?: Promise<unknown>;
          updateCallbackDone?: Promise<unknown>;
          finished?: Promise<unknown>;
        }
      | undefined;
    h?.ready?.catch(() => undefined);
    h?.updateCallbackDone?.catch(() => undefined);
    h?.finished?.catch(() => undefined);
  };

  guardVtPromises(handle);
  activeHandles.set(doc, handle);

  return Promise.resolve(handle?.finished)
    .catch(() => undefined)
    .finally(() => {
      if (documentGenerations.get(doc) === nextGen) {
        activeHandles.delete(doc);
        scrubMorphTokens(doc);
      }
    });
}

export function runMotion(
  recipe: MotionRecipe,
  updateFn: () => void,
  options: Omit<TransitionOptions, "recipe"> = {}
): Promise<void> {
  return transitionTo(updateFn, { ...options, recipe });
}

export function beginAsyncOrigin(
  enterPendingFn: () => void,
  options: Omit<TransitionOptions, "recipe"> = {}
): Promise<void> {
  return transitionTo(enterPendingFn, { ...options, recipe: "loading" });
}

export function settleAsyncOrigin(
  settlement: AsyncSettlement,
  applyOutcomeFn: () => void,
  options: Omit<TransitionOptions, "recipe"> = {}
): Promise<void> {
  const recipe: MotionRecipe =
    settlement === "resolve"
      ? "resolve"
      : settlement === "reject"
        ? "reject"
        : "collapse";
  return transitionTo(applyOutcomeFn, { ...options, recipe });
}

function suppressVtUnhandled(vtHandle: unknown): void {
  const h = vtHandle as
    | {
        ready?: Promise<unknown>;
        updateCallbackDone?: Promise<unknown>;
        finished?: Promise<unknown>;
      }
    | undefined;
  h?.ready?.catch(() => undefined);
  h?.updateCallbackDone?.catch(() => undefined);
  h?.finished?.catch(() => undefined);
}

export function morphOpen(
  containerEl: HTMLElement,
  openDomFn: () => void
): Promise<void> {
  const doc = containerEl.ownerDocument;
  const startVt = (
    doc as unknown as { startViewTransition?: TransitionRunner } | undefined
  )?.startViewTransition;

  if (!doc || typeof startVt !== "function" || prefersReducedMotion(doc)) {
    openDomFn();
    return Promise.resolve();
  }

  scrubMorphTokens(doc);
  const origin = readOrigin(doc);
  if (origin) {
    origin.setAttribute("data-vui-morph", "active");
    containerOrigins.set(containerEl, new WeakRef(origin));
  }

  const handle = startVt.call(doc, () => {
    if (origin) {
      origin.removeAttribute("data-vui-morph");
      origin.setAttribute("data-vui-morph-hidden", "true");
    }
    openDomFn();
    containerEl.setAttribute("data-vui-morph", "active");
  });
  suppressVtUnhandled(handle);

  return Promise.resolve(handle?.finished)
    .catch(() => undefined)
    .finally(() => {
      containerEl.removeAttribute("data-vui-morph");
    });
}

export function morphClose(
  containerEl: HTMLElement,
  closeDomFn: () => void
): Promise<void> {
  const doc = containerEl.ownerDocument;
  const origin = containerOrigins.get(containerEl)?.deref() ?? null;
  const startVt = (
    doc as unknown as { startViewTransition?: TransitionRunner } | undefined
  )?.startViewTransition;

  if (
    !doc ||
    typeof startVt !== "function" ||
    prefersReducedMotion(doc) ||
    !origin
  ) {
    closeDomFn();
    origin?.removeAttribute("data-vui-morph-hidden");
    return Promise.resolve();
  }

  scrubMorphTokens(doc);
  containerEl.setAttribute("data-vui-morph", "active");
  origin.setAttribute("data-vui-morph-hidden", "true");

  const handle = startVt.call(doc, () => {
    containerEl.removeAttribute("data-vui-morph");
    closeDomFn();
    origin.removeAttribute("data-vui-morph-hidden");
    origin.setAttribute("data-vui-morph", "active");
  });
  suppressVtUnhandled(handle);

  return Promise.resolve(handle?.finished)
    .catch(() => undefined)
    .finally(() => {
      origin.removeAttribute("data-vui-morph");
      origin.removeAttribute("data-vui-morph-hidden");
    });
}

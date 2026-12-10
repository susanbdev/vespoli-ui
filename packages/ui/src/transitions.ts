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

/** An allocation returned by allocateTransitionSlot. Pass this exact object to release it. */
export interface TransitionSlot {
  readonly slot: number;
}

interface TransitionAllocation {
  readonly owner: WeakRef<HTMLElement>;
  readonly lease: TransitionSlot;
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
const documentLeases = new WeakMap<Document, Array<TransitionAllocation | undefined>>();
const elementLeases = new WeakMap<HTMLElement, TransitionSlot>();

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
): TransitionSlot | null {
  if (element.ownerDocument !== doc) return null;
  let leases = documentLeases.get(doc);
  if (!leases) {
    leases = Array.from({ length: 8 });
    documentLeases.set(doc, leases);
  }
  const previous = elementLeases.get(element);
  if (previous && leases[previous.slot]?.lease !== previous) return null;
  const slot = previous?.slot ?? leases.findIndex((entry) => !entry?.owner.deref());
  if (slot < 0) return null;

  // A new lease fences a previous allocation even on the same element and index.
  const lease = Object.freeze({ slot });
  leases[slot] = { owner: new WeakRef(element), lease };
  elementLeases.set(element, lease);
  element.setAttribute("data-vui-vt", `slot-${slot}`);
  return lease;
}

/** Release the allocation once its transition settles, including on cancellation. */
export function releaseTransitionSlot(
  doc: Document,
  element: HTMLElement,
  lease: TransitionSlot | null
): void {
  if (!lease || elementLeases.get(element) !== lease) return;
  const leases = documentLeases.get(doc);
  if (!leases || leases[lease.slot]?.lease !== lease) return;
  leases[lease.slot] = undefined;
  elementLeases.delete(element);
  if (element.getAttribute("data-vui-vt") === `slot-${lease.slot}`) {
    element.removeAttribute("data-vui-vt");
  }
}

function advanceGeneration(doc: Document): number {
  const generation = (documentGenerations.get(doc) ?? 0) + 1;
  documentGenerations.set(doc, generation);
  return generation;
}

export function cancelActiveTransition(doc?: Document): boolean {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc) return false;
  const current = activeHandles.get(targetDoc);
  if (current) {
    advanceGeneration(targetDoc);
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

  const generation = advanceGeneration(doc);
  const ownsTransition = () => documentGenerations.get(doc) === generation;

  // Supersede any in-flight transition cleanly so identities never collide
  const prevHandle = activeHandles.get(doc);
  if (prevHandle) {
    activeHandles.delete(doc);
    prevHandle.skipTransition?.();
  }
  scrubMorphTokens(doc);

  const origin = readOrigin(doc);
  if (origin) {
    origin.setAttribute("data-vui-morph", "active");
  }

  const runUpdate = () => {
    if (origin && ownsTransition()) {
      origin.removeAttribute("data-vui-morph");
      origin.setAttribute("data-vui-morph-hidden", "true");
    }
    // Native skipTransition cancels the animation but still runs the DOM update.
    updateFn();
    if (!ownsTransition()) return;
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
  if (ownsTransition()) activeHandles.set(doc, handle);

  return Promise.resolve(handle?.finished)
    .catch(() => undefined)
    .finally(() => {
      if (ownsTransition()) {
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

import { cloneValue, unwrapDeep, type ReactiveHost } from "./reactive.js";

export type Then = (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => unknown;

export function readThen(value: unknown): Then | undefined {
  if (value == null || (typeof value !== "object" && typeof value !== "function")) return;
  const then = Reflect.get(value, "then");
  if (typeof then === "function") return then as Then;
}

export function settleThen(value: unknown, then: Then): Promise<unknown> {
  return Promise.resolve({
    then(resolve: (value: unknown) => void, reject: (reason: unknown) => void) {
      Reflect.apply(then, value, [resolve, reject]);
    }
  });
}

export function requireSynchronous(result: unknown, name: string): void {
  const then = readThen(result);
  if (then) {
    void settleThen(result, then).catch(() => {});
    throw new TypeError(`${name} must be synchronous`);
  }
}

type Subscription<P> = { listener: (state: P) => unknown };

export type Reactor<P> = {
  readonly host: ReactiveHost;
  readState(): Record<string | symbol, unknown>;
  readPublic(): P;
  readDraft(): Record<string | symbol, unknown> | undefined;
  readRoot(): Record<string | symbol, unknown>;
  writeKey(key: string | symbol, value: unknown): void;
  commitRoot(next: Record<string | symbol, unknown>): void;
  batch<T>(update: () => T): T;
  subscribe(listener: (state: P) => unknown): () => void;
};

export function createReactor<P>(
  id: string,
  initialRoot: Record<string | symbol, unknown>,
  keys: readonly (string | symbol)[],
  project: (root: Record<string | symbol, unknown>) => P,
  onAfterPublish?: () => void
): Reactor<P> {
  let state = Object.freeze(initialRoot);
  let publicState = project(state);
  let draft: Record<string | symbol, unknown> | undefined;
  let depth = 0;
  let listeners = new Set<Subscription<P>>();
  let delivering: Set<Subscription<P>> | undefined;

  function subscribe(listener: (value: P) => unknown): () => void {
    const entry = { listener };
    // Membership changes during a delivery take effect on the next round.
    if (listeners === delivering) listeners = new Set(listeners);
    listeners.add(entry);
    return () => {
      if (!listeners.has(entry)) return;
      if (listeners === delivering) listeners = new Set(listeners);
      listeners.delete(entry);
    };
  }

  function publish(next: Record<string | symbol, unknown>): void {
    state = Object.freeze(next);
    publicState = project(state);
    if (delivering) return;

    let failure: { error: unknown } | undefined;
    try {
      let delivered: Record<string | symbol, unknown>;
      do {
        delivered = state;
        const deliveredPublic = publicState;
        delivering = listeners;
        for (const { listener } of delivering) {
          try {
            const result = listener(deliveredPublic);
            if (result !== undefined) requireSynchronous(result, "Store subscribers");
          } catch (error) {
            failure ??= { error };
          }
        }
        if (onAfterPublish) {
          try {
            onAfterPublish();
          } catch (error) {
            failure ??= { error };
          }
        }
      } while (state !== delivered);
    } finally {
      delivering = undefined;
    }
    if (failure) throw failure.error;
  }

  function readRoot(): Record<string | symbol, unknown> {
    return draft ?? state;
  }

  function commitRoot(next: Record<string | symbol, unknown>): void {
    if (depth) {
      draft = next;
    } else {
      publish(next);
    }
  }

  function writeKey(key: string | symbol, value: unknown): void {
    const clean = unwrapDeep(value);
    const current = readRoot();
    if (Object.is(current[key], clean)) return;
    if (depth) {
      (draft ??= cloneValue(current))[key] = clean;
    } else {
      const next = cloneValue(current);
      next[key] = clean;
      publish(next);
    }
  }

  function commitBatch(): void {
    if (--depth === 0 && draft) {
      const next = draft;
      draft = undefined;
      if (keys.some((key) => !Object.is(state[key], next[key]))) {
        publish(next);
      }
    }
  }

  function combineErrors(operation: unknown, subscriber: unknown): AggregateError {
    return new AggregateError([operation, subscriber], `[${id}] Store operation and subscriber failed`, {
      cause: operation
    });
  }

  function batch<T>(update: () => T): T {
    depth++;
    let result: T;
    try {
      result = update();
    } catch (operation) {
      try {
        commitBatch();
      } catch (subscriber) {
        throw combineErrors(operation, subscriber);
      }
      throw operation;
    }

    try {
      commitBatch();
    } catch (subscriber) {
      // Keep an asynchronous operation observable when synchronous delivery fails.
      let then: Then | undefined;
      try {
        then = readThen(result);
      } catch (operation) {
        throw combineErrors(operation, subscriber);
      }
      if (then) {
        return settleThen(result, then).then(
          () => { throw subscriber; },
          (operation: unknown) => { throw combineErrors(operation, subscriber); }
        ) as T;
      }
      throw subscriber;
    }
    return result;
  }

  const host: ReactiveHost = { readRoot, commitRoot, batch };

  return {
    host,
    readState: () => state,
    readPublic: () => publicState,
    readDraft: () => draft,
    readRoot,
    writeKey,
    commitRoot,
    batch,
    subscribe
  };
}

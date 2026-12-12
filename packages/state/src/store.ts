import type { Immutable } from "./immutable.js";

type StateFields<S> = { -readonly [K in keyof S]: Immutable<S[K]> };
type ReadonlyState<S> = Readonly<StateFields<S>>;
type Listener<S> = (state: ReadonlyState<S>) => unknown;
type Subscription<S> = { listener: Listener<S> };
type Patch<S, T> = Partial<StateFields<S>> | ((state: StateFields<S>) => T);
export type Synchronous<T> = T & (Extract<T, PromiseLike<unknown>> extends never ? unknown : never);
export type Getters<S> = Record<string, (state: ReadonlyState<S>) => unknown>;
export type Actions = Record<string, (...args: never[]) => unknown>;
type GetterValues<G> = { readonly [K in keyof G]: G[K] extends (...args: never[]) => infer R ? Immutable<R> : never };
type BoundActions<A> = { readonly [K in keyof A]: OmitThisParameter<A[K]> };

type StoreMethods<S> = {
  readonly $id: string;
  readonly $state: ReadonlyState<S>;
  $patch<T>(update: (state: StateFields<S>) => T): T;
  $patch(update: Partial<StateFields<S>>): void;
  $patch<T>(update: Patch<S, T>): T | void;
  $reset(): void;
  $subscribe<T>(listener: (state: ReadonlyState<S>) => Synchronous<T>): () => void;
};

export type Store<S, G, A> = StateFields<S> & GetterValues<G> & BoundActions<A> & StoreMethods<S>;
export type StoreSnapshot<S, G, A> = Readonly<Store<S, G, A>>;

export type StoreOptions<S, G extends Getters<S>, A extends Actions> = {
  state: () => S;
  getters?: G & Getters<S> & ThisType<ReadonlyState<S> & GetterValues<G>>;
  actions?: A & ThisType<Store<S, G, A>>;
};

type Then = (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => unknown;

function readThen(value: unknown): Then | undefined {
  if (value == null || (typeof value !== "object" && typeof value !== "function")) return;
  const then = Reflect.get(value, "then");
  if (typeof then === "function") return then as Then;
}

function settleThen(value: unknown, then: Then): Promise<unknown> {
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

export function createStore<S extends object, G extends Getters<S>, A extends Actions>(
  id: string,
  options: StoreOptions<S, G, A>
) {
  function readState(): StateFields<S> {
    const value = options.state();
    const prototype = value == null ? undefined : Object.getPrototypeOf(value);
    if ((prototype !== Object.prototype && prototype !== null) ||
        Reflect.ownKeys(value).length !== Object.keys(value).length) {
      throw new TypeError(`[${id}] State must be a plain object with enumerable string keys`);
    }
    return { ...value } as StateFields<S>;
  }

  let state = Object.freeze(readState());
  let hydrationState = typeof window === "undefined" ? undefined : state;
  const keys = Object.keys(state) as (keyof S)[];
  let draft: StateFields<S> | undefined;
  let depth = 0;
  let listeners = new Set<Subscription<S>>();
  let delivering: Set<Subscription<S>> | undefined;
  let viewedState: ReadonlyState<S> | undefined;
  let view: StoreSnapshot<S, G, A>;
  let hydrationView: StoreSnapshot<S, G, A> | undefined;
  const getterValues = new WeakMap<object, Map<string, unknown>>();

  function subscribe(listener: Listener<S>): () => void {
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

  function publish(next: StateFields<S>): void {
    state = Object.freeze(next);
    if (delivering || !listeners.size) return;

    let failure: { error: unknown } | undefined;
    try {
      let delivered: ReadonlyState<S>;
      do {
        delivered = state;
        delivering = listeners;
        for (const { listener } of delivering) {
          try {
            const result = listener(delivered);
            if (result !== undefined) requireSynchronous(result, "Store subscribers");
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

  function write<K extends keyof S>(key: K, value: StateFields<S>[K]): void {
    if (Object.is((draft ?? state)[key], value)) return;
    if (depth) {
      (draft ??= { ...state })[key] = value;
    } else {
      publish({ ...state, [key]: value });
    }
  }

  function commitBatch(): void {
    if (--depth === 0 && draft) {
      const next = draft;
      draft = undefined;
      if (keys.some((key) => !Object.is(state[key], next[key]))) publish(next);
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

  function patch<T>(update: Patch<S, T>): T | void {
    if (typeof update === "function") return batch(() => update(store));
    const updates = Object.keys(update) as (keyof S)[];
    for (const key of updates) {
      if (!Object.hasOwn(state, key)) throw new TypeError(`[${id}] Unknown state key: ${String(key)}`);
    }
    batch(() => {
      for (const key of updates) write(key, update[key] as StateFields<S>[typeof key]);
    });
  }

  function reset(): void {
    const next = readState();
    if (keys.length !== Object.keys(next).length || keys.some((key) => !Object.hasOwn(next, key))) {
      throw new TypeError(`[${id}] The state factory must return the same keys on reset`);
    }
    patch(next);
  }

  const methods = { $id: id, $patch: patch, $reset: reset, $subscribe: subscribe };
  function checkMember(key: string): void {
    if (key === "$state" || key in methods) throw new TypeError(`[${id}] Duplicate store key: ${key}`);
  }

  const getters: Getters<S> = options.getters ?? {};
  for (const [key, getter] of Object.entries(getters)) {
    checkMember(key);
    Object.defineProperty(methods, key, {
      get(this: StoreSnapshot<S, G, A>) {
        if (this === store) {
          if (draft) return getter.call(store, draft);
          return Reflect.get(getSnapshot(), key);
        }
        let cache = getterValues.get(this);
        if (!cache) getterValues.set(this, cache = new Map());
        if (!cache.has(key)) cache.set(key, getter.call(this, this.$state));
        return cache.get(key);
      }
    });
  }

  const actions: Actions = options.actions ?? {};
  for (const [key, action] of Object.entries(actions)) {
    checkMember(key);
    Object.defineProperty(methods, key, {
      value: (...args: never[]) => batch(() => action.apply(store, args))
    });
  }
  Object.freeze(methods);

  const store = Object.create(methods) as Store<S, G, A>;
  Object.defineProperty(store, "$state", {
    get: () => draft ? Object.freeze({ ...draft }) : state
  });
  for (const key of keys) {
    checkMember(String(key));
    Object.defineProperty(store, key, {
      enumerable: true,
      get: () => (draft ?? state)[key],
      set: (value: StateFields<S>[typeof key]) => write(key, value)
    });
  }
  Object.seal(store);

  function createSnapshot(value: ReadonlyState<S>): StoreSnapshot<S, G, A> {
    const next = Object.assign(Object.create(methods), value);
    Object.defineProperty(next, "$state", { value });
    return Object.freeze(next);
  }

  function getSnapshot(): StoreSnapshot<S, G, A> {
    if (viewedState !== state) {
      view = createSnapshot(state);
      viewedState = state;
    }
    return view;
  }

  function captureSeed(): void {
    if (hydrationState) {
      hydrationState = state;
      hydrationView = undefined;
    }
  }

  function getServerSnapshot(): StoreSnapshot<S, G, A> {
    if (!hydrationState) return getSnapshot();
    // Read the initialization state even if writes precede every hydrated subscriber.
    return hydrationView ??= state === hydrationState ? getSnapshot() : createSnapshot(hydrationState);
  }

  return { store, getSnapshot, getServerSnapshot, captureSeed, subscribe };
}

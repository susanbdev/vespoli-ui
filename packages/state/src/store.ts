import type { Immutable } from "./immutable.js";
import type { ListChannel, ListKey } from "./list.js";
import { ReactiveCache, toRaw, unwrapDeep } from "./reactive.js";
import { createReactor } from "./reactor.js";

export type StateFields<S> = { -readonly [K in keyof S]: S[K] };
export type ReadonlyState<S> = Readonly<{ [K in keyof S]: Immutable<S[K]> }>;
type Patch<S, T> = Partial<StateFields<S>> | ((state: StateFields<S>) => T);
export type Synchronous<T> = T & (Extract<T, PromiseLike<unknown>> extends never ? unknown : never);
export type Getters<S> = Record<string, (state: ReadonlyState<S>) => unknown>;
export type Actions = Record<string, (...args: never[]) => unknown>;
type GetterValues<G> = { readonly [K in keyof G]: G[K] extends (...args: never[]) => infer R ? Immutable<R> : never };
type BoundActions<A> = { readonly [K in keyof A]: OmitThisParameter<A[K]> };

export type StoreMethods<S> = {
  readonly $id: string;
  readonly $state: ReadonlyState<S>;
  $patch<T>(update: (state: StateFields<S>) => T): T;
  $patch(update: Partial<StateFields<S>>): void;
  $patch<T>(update: Patch<S, T>): T | void;
  $reset(): void;
  $subscribe<T>(listener: (state: ReadonlyState<S>) => Synchronous<T>): () => void;
};

export type Store<S, G, A> = StateFields<S> & GetterValues<G> & BoundActions<A> & StoreMethods<S>;
export type StoreSnapshot<S, G, A> = ReadonlyState<S> & GetterValues<G> & BoundActions<A> & StoreMethods<S>;

export type StoreOptions<S, G extends Getters<S>, A extends Actions> = {
  state: () => S;
  getters?: G & Getters<S> & ThisType<ReadonlyState<S> & GetterValues<G>>;
  actions?: A & ThisType<Store<S, G, A>>;
};

export type StoreInstance<Snap, RawStore> = {
  store: RawStore;
  getSnapshot: () => Snap;
  getServerSnapshot: () => Snap;
  captureSeed: () => void;
  subscribe: (listener: () => void) => () => void;
  readonly trackedKeys: ReadonlySet<PropertyKey>;
  readonly listChannels?: ReadonlyMap<PropertyKey, ListChannel>;
  readonly readListKeyServer?: (listKey: PropertyKey, idKey: ListKey) => unknown;
  readonly readListIdsServer?: (listKey: PropertyKey) => readonly ListKey[];
};

export function createStore<S extends object, G extends Getters<S>, A extends Actions>(
  id: string,
  options: StoreOptions<S, G, A>
): StoreInstance<StoreSnapshot<S, G, A>, Store<S, G, A>> {
  function readState(): Record<string | symbol, unknown> {
    const value = options.state();
    const prototype = value == null ? undefined : Object.getPrototypeOf(value);
    if ((prototype !== Object.prototype && prototype !== null) ||
        Reflect.ownKeys(value).length !== Object.keys(value).length) {
      throw new TypeError(`[${id}] State must be a plain object with enumerable string keys`);
    }
    return unwrapDeep({ ...value }) as Record<string | symbol, unknown>;
  }

  const initial = readState();
  const keys = Object.keys(initial) as (keyof S & string)[];
  const reactor = createReactor<ReadonlyState<S>>(id, initial, keys, (root) => root as ReadonlyState<S>);
  let hydrationState = typeof window === "undefined" ? undefined : reactor.readPublic();
  let viewedState: ReadonlyState<S> | undefined;
  let view: StoreSnapshot<S, G, A>;
  let hydrationView: StoreSnapshot<S, G, A> | undefined;
  const getterValues = new WeakMap<object, Map<string, unknown>>();
  const reactive = new ReactiveCache();

  function patch<T>(update: Patch<S, T>): T | void {
    if (typeof update === "function") return reactor.batch(() => update(store));
    const updates = Object.keys(update) as (keyof S & string)[];
    const currentState = reactor.readState();
    for (const key of updates) {
      if (!Object.hasOwn(currentState, key)) throw new TypeError(`[${id}] Unknown state key: ${String(key)}`);
    }
    reactor.batch(() => {
      for (const key of updates) reactor.writeKey(key, toRaw(update[key]));
    });
  }

  function reset(): void {
    const next = readState();
    if (keys.length !== Object.keys(next).length || keys.some((key) => !Object.hasOwn(next, key))) {
      throw new TypeError(`[${id}] The state factory must return the same keys on reset`);
    }
    patch(next as Partial<StateFields<S>>);
  }

  const methods = { $id: id, $patch: patch, $reset: reset, $subscribe: reactor.subscribe };
  function checkMember(key: string): void {
    if (key === "$state" || key in methods) throw new TypeError(`[${id}] Duplicate store key: ${key}`);
  }

  const trackedKeys = new Set<PropertyKey>(keys);
  const getters: Getters<S> = options.getters ?? {};
  for (const [key, getter] of Object.entries(getters)) {
    checkMember(key);
    trackedKeys.add(key);
    Object.defineProperty(methods, key, {
      get(this: StoreSnapshot<S, G, A>) {
        if (this === store) {
          const draft = reactor.readDraft();
          if (draft) return getter.call(store as unknown as ReadonlyState<S> & GetterValues<G>, draft as ReadonlyState<S>);
          return Reflect.get(getSnapshot(), key);
        }
        let cache = getterValues.get(this);
        if (!cache) getterValues.set(this, cache = new Map());
        if (!cache.has(key)) cache.set(key, getter.call(this as unknown as ReadonlyState<S> & GetterValues<G>, this.$state));
        return cache.get(key);
      }
    });
  }

  const actions: Actions = options.actions ?? {};
  for (const [key, action] of Object.entries(actions)) {
    checkMember(key);
    Object.defineProperty(methods, key, {
      value: (...args: never[]) => reactor.batch(() => action.apply(store, args))
    });
  }
  Object.freeze(methods);

  const store = Object.create(methods) as Store<S, G, A>;
  Object.defineProperty(store, "$state", {
    get: () => {
      const draft = reactor.readDraft();
      return draft ? Object.freeze({ ...draft }) : reactor.readPublic();
    }
  });
  for (const key of keys) {
    checkMember(key);
    Object.defineProperty(store, key, {
      enumerable: true,
      get: () => reactive.wrapLive(reactor.host, [key]),
      set: (value: StateFields<S>[typeof key]) => reactor.writeKey(key, value)
    });
  }
  Object.seal(store);

  function createSnapshot(value: ReadonlyState<S>): StoreSnapshot<S, G, A> {
    const next = Object.create(methods) as StoreSnapshot<S, G, A>;
    Object.defineProperty(next, "$state", { value, configurable: false });
    return Object.freeze(Object.assign(next, value)) as StoreSnapshot<S, G, A>;
  }

  function getSnapshot(): StoreSnapshot<S, G, A> {
    const cur = reactor.readPublic();
    if (viewedState !== cur) {
      view = createSnapshot(cur);
      viewedState = cur;
    }
    return view;
  }

  function captureSeed(): void {
    if (hydrationState) {
      hydrationState = reactor.readPublic();
      hydrationView = undefined;
    }
  }

  function getServerSnapshot(): StoreSnapshot<S, G, A> {
    if (!hydrationState) return getSnapshot();
    // Read the initialization state even if writes precede every hydrated subscriber.
    return hydrationView ??= reactor.readPublic() === hydrationState ? getSnapshot() : createSnapshot(hydrationState);
  }

  return {
    store,
    getSnapshot,
    getServerSnapshot,
    captureSeed,
    subscribe: (listener: () => void) => reactor.subscribe(listener),
    trackedKeys
  };
}

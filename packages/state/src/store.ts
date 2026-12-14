import type { Immutable } from "./immutable.js";
import type { ListChannel, ListKey } from "./list.js";
import {
  cloneIncoming, freezeDeep, ReactiveCache, toRaw, unwrapDeep, wrapReadOnly,
  type ReactiveHost
} from "./reactive.js";
import { createReactor } from "./reactor.js";

export type StateFields<S> = { -readonly [K in keyof S]: Immutable<S[K]> };
export type MutableStateFields<S> = { -readonly [K in keyof S]: S[K] };
export type ReadonlyState<S> = Readonly<{ [K in keyof S]: Immutable<S[K]> }>;
type Patch<S, T> = Partial<StateFields<S>> | ((state: MutableStateFields<S>) => T);
export type Synchronous<T> = T & (Extract<T, PromiseLike<unknown>> extends never ? unknown : never);
export type Getters<S> = Record<string, (state: ReadonlyState<S>) => unknown>;
export type Actions = Record<string, (...args: never[]) => unknown>;
type GetterValues<G> = { readonly [K in keyof G]: G[K] extends (...args: never[]) => infer R ? Immutable<R> : never };
type BoundActions<A> = { readonly [K in keyof A]: OmitThisParameter<A[K]> };

export type StoreMethods<S> = {
  readonly $id: string;
  readonly $state: ReadonlyState<S>;
  $patch<T>(update: (state: MutableStateFields<S>) => T): T;
  $patch(update: Partial<StateFields<S>>): void;
  $patch<T>(update: Patch<S, T>): T | void;
  $reset(): void;
  $subscribe<T>(listener: (state: ReadonlyState<S>) => Synchronous<T>): () => void;
};

export type Store<S, G, A> = StateFields<S> & GetterValues<G> & BoundActions<A> & StoreMethods<S>;
export type ActionStore<S, G, A> = MutableStateFields<S> & GetterValues<G> & BoundActions<A> & StoreMethods<S>;
export type StoreSnapshot<S, G, A> = ReadonlyState<S> & GetterValues<G> & BoundActions<A> & StoreMethods<S>;

export type StoreOptions<S, G extends Getters<S>, A extends Actions> = {
  state: () => S;
  getters?: G & Getters<S> & ThisType<ReadonlyState<S> & GetterValues<G>>;
  actions?: A & ThisType<ActionStore<S, G, A>>;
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
    const cloned = cloneIncoming(value) as Record<string | symbol, unknown>;
    return freezeDeep(cloned);
  }

  const initial = readState();
  const keys = Object.keys(initial) as (keyof S & string)[];

  function freezeStateRoot(next: Record<string | symbol, unknown>): Record<string | symbol, unknown> {
    for (const key of keys) {
      next[key] = freezeDeep(unwrapDeep(next[key]));
    }
    return next;
  }

  function extractPublicState(root: Record<string | symbol, unknown>): ReadonlyState<S> {
    const pub: Record<string, unknown> = {};
    for (const key of keys) {
      pub[key] = wrapReadOnly(freezeDeep(unwrapDeep(root[key])));
    }
    return Object.freeze(pub) as ReadonlyState<S>;
  }

  const reactor = createReactor<ReadonlyState<S>>(id, initial, keys, extractPublicState);
  const reactiveHost: ReactiveHost = {
    readRoot: reactor.host.readRoot,
    commitRoot: (next) => reactor.host.commitRoot(freezeStateRoot(next)),
    batch: reactor.host.batch
  };

  let hydrationState = typeof window === "undefined" ? undefined : reactor.readPublic();
  let viewedState: ReadonlyState<S> | undefined;
  let view: StoreSnapshot<S, G, A>;
  let hydrationView: StoreSnapshot<S, G, A> | undefined;
  const getterValues = new WeakMap<object, Map<string, unknown>>();
  const reactive = new ReactiveCache();

  function writeStateSlot(key: keyof S & string, value: unknown): void {
    const raw = toRaw(value);
    const cur = (reactor.readDraft() ?? reactor.readState())[key];
    if (Object.is(cur, raw)) return;
    reactor.writeKey(key, freezeDeep(cloneIncoming(value)));
  }

  function patch<T>(update: Patch<S, T>): T | void {
    if (typeof update === "function") return reactor.batch(() => update(actionStore));
    const updates = Object.keys(update) as (keyof S & string)[];
    const currentState = reactor.readState();
    for (const key of updates) {
      if (!Object.hasOwn(currentState, key)) throw new TypeError(`[${id}] Unknown state key: ${String(key)}`);
    }
    reactor.batch(() => {
      for (const key of updates) writeStateSlot(key, update[key]);
    });
  }

  function reset(): void {
    const next = readState();
    if (keys.length !== Object.keys(next).length || keys.some((key) => !Object.hasOwn(next, key))) {
      throw new TypeError(`[${id}] The state factory must return the same keys on reset`);
    }
    reactor.batch(() => {
      for (const key of keys) reactor.writeKey(key, next[key]);
    });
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
        if (this === (store as unknown) || this === (actionStore as unknown)) {
          const draft = reactor.readDraft();
          if (draft) {
            const draftSnap = createSnapshot(extractPublicState(draft));
            return Reflect.get(draftSnap, key);
          }
          return Reflect.get(getSnapshot(), key);
        }
        let cache = getterValues.get(this);
        if (!cache) getterValues.set(this, cache = new Map());
        if (!cache.has(key)) {
          const computed = getter.call(this as unknown as ReadonlyState<S> & GetterValues<G>, this.$state);
          cache.set(key, wrapReadOnly(freezeDeep(unwrapDeep(computed))));
        }
        return cache.get(key);
      }
    });
  }

  const actions: Actions = options.actions ?? {};
  for (const [key, action] of Object.entries(actions)) {
    checkMember(key);
    Object.defineProperty(methods, key, {
      value: (...args: never[]) => reactor.batch(() => action.apply(actionStore, args))
    });
  }
  Object.freeze(methods);

  // Internal writable view bound ONLY as `this` inside actions and as the draft argument in `$patch(fn)`.
  const actionStore = Object.create(methods) as ActionStore<S, G, A>;
  Object.defineProperty(actionStore, "$state", {
    get: () => {
      const draft = reactor.readDraft();
      return draft ? extractPublicState(draft) : reactor.readPublic();
    }
  });
  for (const key of keys) {
    checkMember(key);
    Object.defineProperty(actionStore, key, {
      enumerable: true,
      get: () => reactive.wrapLive(reactiveHost, [key]),
      set: (value: MutableStateFields<S>[typeof key]) => writeStateSlot(key, value)
    });
  }
  Object.seal(actionStore);

  // Public store returned by `getStore()`: exposes deeply read-only values on read while
  // keeping top-level setter compatibility (`store.count = 3`).
  const store = Object.create(methods) as Store<S, G, A>;
  Object.defineProperty(store, "$state", {
    get: () => {
      const draft = reactor.readDraft();
      return draft ? extractPublicState(draft) : reactor.readPublic();
    }
  });
  for (const key of keys) {
    Object.defineProperty(store, key, {
      enumerable: true,
      get: () => {
        const draft = reactor.readDraft();
        return draft ? extractPublicState(draft)[key] : reactor.readPublic()[key];
      },
      set: (value: StateFields<S>[typeof key]) => writeStateSlot(key, value)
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

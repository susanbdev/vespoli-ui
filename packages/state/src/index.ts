"use client";

import { useSelection } from "./selection.js";
import { createStore, requireSynchronous } from "./store.js";
import type { Actions, Getters, Store, StoreOptions, StoreSnapshot, Synchronous } from "./store.js";

export type { Immutable } from "./immutable.js";
export type { Store, StoreOptions, StoreSnapshot } from "./store.js";

declare const scopeBrand: unique symbol;
export type StoreScope = { readonly [scopeBrand]: true };

const initializations = new WeakMap<StoreScope, (() => void)[]>();

export function createStoreScope<T>(initialize?: (scope: StoreScope) => Synchronous<T>): StoreScope {
  const scope = {} as StoreScope;
  if (initialize) {
    const captures: (() => void)[] = [];
    initializations.set(scope, captures);
    try {
      requireSynchronous(initialize(scope), "Store scope initialization");
      for (const capture of captures) capture();
    } finally {
      initializations.delete(scope);
    }
  }
  return scope;
}

export type SelectionOptions<T> = {
  scope?: StoreScope;
  equal?: (left: T, right: T) => boolean;
};

export type StoreHook<S, G, A> = {
  (select?: undefined, options?: SelectionOptions<StoreSnapshot<S, G, A>>): StoreSnapshot<S, G, A>;
  <T>(select: (snapshot: StoreSnapshot<S, G, A>) => T, options?: SelectionOptions<T>): T;
  readonly $id: string;
  getStore(scope?: StoreScope): Store<S, G, A>;
};

function keepValue<T>(value: T): T {
  return value;
}

export function defineStore<
  S extends object,
  G extends Getters<S> = {},
  A extends Actions = {}
>(id: string, options: StoreOptions<S, G, A>): StoreHook<S, G, A> {
  type Snapshot = StoreSnapshot<S, G, A>;
  type Instance = ReturnType<typeof createStore<S, G, A>>;
  const instances = new WeakMap<StoreScope, Instance>();
  let defaultStore: Instance | undefined;

  function getInstance(scope?: StoreScope): Instance {
    if (!scope) return defaultStore ??= createStore(id, options);
    let instance = instances.get(scope);
    if (!instance) {
      instance = createStore(id, options);
      instances.set(scope, instance);
      initializations.get(scope)?.push(instance.captureSeed);
    }
    return instance;
  }

  function useStore(select?: undefined, selection?: SelectionOptions<Snapshot>): Snapshot;
  function useStore<T>(select: (snapshot: Snapshot) => T, selection?: SelectionOptions<T>): T;
  function useStore<T>(
    select?: (snapshot: Snapshot) => T,
    selection?: SelectionOptions<T | Snapshot>
  ): T | Snapshot {
    return useSelection(getInstance(selection?.scope), select ?? keepValue, selection?.equal ?? Object.is);
  }

  return Object.assign(useStore, {
    $id: id,
    getStore: (scope?: StoreScope) => getInstance(scope).store
  });
}

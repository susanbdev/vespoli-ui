"use client";

import { list } from "./list.js";
import type { ListKey, ListOptions, ListRef, ListView } from "./list.js";
import { requireSynchronous } from "./reactor.js";
import { useStoreSelection } from "./selection.js";
import { createSetupStore, derived, state } from "./setup.js";
import type { DerivedRef, SetupStore, StateRef } from "./setup.js";
import { createStore } from "./store.js";
import type { Actions, Getters, Store, StoreInstance, StoreOptions, StoreSnapshot, Synchronous } from "./store.js";

export { derived, list, state };
export { toRaw } from "./reactive.js";
export type { Immutable } from "./immutable.js";
export type { ListKey, ListOptions, ListRef, ListView };
export type { DerivedRef, SetupStore, StateRef };
export type { Store, StoreOptions, StoreSnapshot };

declare const scopeBrand: unique symbol;
export type StoreScope = { readonly [scopeBrand]: true };

const initializations = new WeakMap<StoreScope, (() => void)[]>();
let autoStoreId = 0;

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

export type SelectorOptions<T> = {
  equal?: (left: T, right: T) => boolean;
  scope?: StoreScope;
};

export type StoreHook<S, G, A> = {
  (selector?: undefined, options?: { scope?: StoreScope }): StoreSnapshot<S, G, A>;
  <T>(selector: (store: StoreSnapshot<S, G, A>) => T, options?: SelectorOptions<T>): T;
  getStore(scope?: StoreScope): Store<S, G, A>;
};

export type SetupStoreHook<R extends Record<string, unknown>> = {
  (selector?: undefined, options?: { scope?: StoreScope }): SetupStore<R>;
  <T>(selector: (store: SetupStore<R>) => T, options?: SelectorOptions<T>): T;
  getStore(scope?: StoreScope): SetupStore<R>;
};

function bindStoreHook<Snap extends object, RawStore>(
  create: () => StoreInstance<Snap, RawStore>
) {
  let globalInstance: StoreInstance<Snap, RawStore> | undefined;
  const scoped = new WeakMap<StoreScope, StoreInstance<Snap, RawStore>>();

  function getInstance(scope?: StoreScope): StoreInstance<Snap, RawStore> {
    if (!scope) return globalInstance ??= create();
    let instance = scoped.get(scope);
    if (!instance) {
      instance = create();
      scoped.set(scope, instance);
      initializations.get(scope)?.push(instance.captureSeed);
    }
    return instance;
  }

  function useStore(
    selector?: (snapshot: Snap) => unknown,
    options?: SelectorOptions<unknown>
  ): unknown {
    const instance = getInstance(options?.scope);
    return useStoreSelection(instance, selector, options?.equal);
  }

  useStore.getStore = (scope?: StoreScope): RawStore => getInstance(scope).store;
  return useStore;
}

export function defineStore<R extends Record<string, unknown>>(
  setup: () => R
): SetupStoreHook<R>;
export function defineStore<R extends Record<string, unknown>>(
  id: string,
  setup: () => R
): SetupStoreHook<R>;
export function defineStore<S extends object, G extends Getters<S> = Record<never, never>, A extends Actions = Record<never, never>>(
  id: string,
  options: StoreOptions<S, G, A>
): StoreHook<S, G, A>;
export function defineStore(
  idOrSetup: string | (() => Record<string, unknown>),
  optionsOrSetup?: StoreOptions<object, Getters<object>, Actions> | (() => Record<string, unknown>)
): unknown {
  if (typeof idOrSetup === "function") {
    const generatedId = `store_${++autoStoreId}`;
    return bindStoreHook(() => createSetupStore(generatedId, idOrSetup));
  }
  if (typeof optionsOrSetup === "function") {
    return bindStoreHook(() => createSetupStore(idOrSetup, optionsOrSetup));
  }
  return bindStoreHook(() => createStore(idOrSetup, optionsOrSetup!));
}

// Pinia-style setup store for @susanbdev/state:
// - state() for single values OR grouped plain objects (return namespaced OR spread via ...s)
// - list() for keyed O(1) / auto-sorted reactive arrays (zero index juggling)
// - derived() for lazy snapshot-cached deeply read-only projections
// - Strictly read-only snapshots outside the store; direct copy-on-write mutations ONLY inside store functions.

import type { Immutable } from "./immutable.js";
import {
  createListEngine, isListRef, runWithListCollector,
  type InternalListRef, type ListChannel, type ListDeltaNode, type ListEngine, type ListKey, type ListRef, type ListView
} from "./list.js";
import {
  cloneValue, freezeDeep, isPlainObject, isTypedArray, ReactiveCache, toRaw, unwrapDeep, wrapReadOnly,
  type ReactiveHost
} from "./reactive.js";
import { createReactor, requireSynchronous } from "./reactor.js";
import type { StoreInstance, Synchronous } from "./store.js";

const STATE_REF_SYMBOL = Symbol("vespoli.state.ref");
const DERIVED_REF_SYMBOL = Symbol("vespoli.state.derived");
declare const GROUP_VALUE_SYMBOL: unique symbol;
const BLOCKED_KEYS = new Set<PropertyKey>(["__proto__", "constructor", "prototype"]);
const RESERVED_NAMES = new Set(["$id", "$state", "$patch", "$reset", "$subscribe"]);

type SpreadableFields<T> = T extends object
  ? T extends readonly unknown[] | Map<unknown, unknown> | Set<unknown> | Date | ArrayBufferLike | ArrayBufferView | ((...args: never[]) => unknown)
    ? unknown
    : { readonly [K in keyof T as K extends "value" ? never : K]: StateRef<T[K]> } & { readonly [GROUP_VALUE_SYMBOL]: T }
  : unknown;

export type StateRef<T> = {
  readonly [STATE_REF_SYMBOL]: true;
  value: T;
} & SpreadableFields<T>;

export type DerivedRef<T> = {
  readonly [DERIVED_REF_SYMBOL]: true;
  readonly value: Immutable<T>;
};

type InternalStateRef<T = unknown> = {
  readonly [STATE_REF_SYMBOL]: true;
  value: T;
  read: () => T;
  write: (next: T) => void;
  readonly parent?: InternalStateRef;
  readonly fieldKey?: string;
  readonly groupChildren?: Map<string, InternalStateRef>;
};

type InternalDerivedRef<T = unknown> = DerivedRef<T> & {
  compute: () => T;
  read: () => Immutable<T>;
};

type SetupCollector = {
  refs: InternalStateRef[];
  deriveds: InternalDerivedRef[];
  lists: InternalListRef[];
};

let activeSetup: SetupCollector | undefined;

function createFieldRef<T>(
  parent: InternalStateRef,
  fieldKey: string
): InternalStateRef<T> {
  const ref = {} as InternalStateRef<T>;
  Object.defineProperties(ref, {
    [STATE_REF_SYMBOL]: { value: true, enumerable: false },
    parent: { value: parent, enumerable: false },
    fieldKey: { value: fieldKey, enumerable: false },
    read: {
      value: () => (parent.read() as Record<string, unknown>)[fieldKey] as T,
      writable: true,
      enumerable: false
    },
    write: {
      value: (next: T) => {
        const cur = parent.read();
        if (isPlainObject(cur)) {
          cur[fieldKey] = unwrapDeep(next);
        }
      },
      writable: true,
      enumerable: false
    },
    value: {
      enumerable: false,
      get: () => ref.read(),
      set: (next: T) => { ref.write(next); }
    }
  });
  return ref;
}

export function state<T>(initial: T): StateRef<T> {
  const cleanInitial = unwrapDeep(initial);
  let staged = isPlainObject(cleanInitial) ? cloneValue(cleanInitial) : cleanInitial;
  const ref = {} as InternalStateRef<T>;
  const groupChildren = isPlainObject(cleanInitial) ? new Map<string, InternalStateRef>() : undefined;

  Object.defineProperties(ref, {
    [STATE_REF_SYMBOL]: { value: true, enumerable: false },
    groupChildren: { value: groupChildren, enumerable: false },
    read: { value: () => staged, writable: true, enumerable: false },
    write: {
      value: (next: T) => { staged = unwrapDeep(next); },
      writable: true,
      enumerable: false
    },
    value: {
      enumerable: false,
      get: () => ref.read(),
      set: (next: T) => { ref.write(next); }
    }
  });

  if (groupChildren && isPlainObject(cleanInitial)) {
    for (const key of Object.keys(cleanInitial)) {
      if (key === "value" || BLOCKED_KEYS.has(key)) continue;
      const child = createFieldRef(ref as InternalStateRef, key);
      groupChildren.set(key, child);
      Object.defineProperty(ref, key, {
        value: child,
        enumerable: true,
        configurable: false
      });
    }
  }

  if (activeSetup) activeSetup.refs.push(ref as InternalStateRef);
  return ref as unknown as StateRef<T>;
}

export function derived<T>(compute: () => T): DerivedRef<T> {
  const ref: InternalDerivedRef<T> = {
    [DERIVED_REF_SYMBOL]: true,
    compute,
    read: () => compute() as Immutable<T>,
    get value(): Immutable<T> {
      return ref.read();
    }
  };
  if (activeSetup) activeSetup.deriveds.push(ref as InternalDerivedRef);
  return ref;
}

function isStateRef(value: unknown): value is InternalStateRef {
  return value !== null && typeof value === "object" && Boolean((value as Record<symbol, unknown>)[STATE_REF_SYMBOL]);
}

function isDerivedRef(value: unknown): value is InternalDerivedRef {
  return value !== null && typeof value === "object" && Boolean((value as Record<symbol, unknown>)[DERIVED_REF_SYMBOL]);
}

// Strip non-enumerable StateRef metadata keys when callers return `{ ...groupedState, ... }`,
// while preserving any explicit user-defined `value` member (state/list/derived/action/constant).
type CleanSetupReturn<R> = R extends { readonly [STATE_REF_SYMBOL]: true }
  ? {
      [K in keyof R as K extends typeof STATE_REF_SYMBOL | typeof GROUP_VALUE_SYMBOL
        ? never
        : K extends "value"
          ? typeof GROUP_VALUE_SYMBOL extends keyof R
            ? [R[K]] extends [NonNullable<R[typeof GROUP_VALUE_SYMBOL]>]
              ? [NonNullable<R[typeof GROUP_VALUE_SYMBOL]>] extends [R[K]]
                ? never
                : K
              : K
            : never
          : K]: R[K];
    }
  : R;

export type SetupStateKeys<R> = {
  [K in keyof CleanSetupReturn<R>]: CleanSetupReturn<R>[K] extends StateRef<unknown> ? K : never;
}[keyof CleanSetupReturn<R>];

export type SetupStateFields<R> = {
  -readonly [K in SetupStateKeys<R>]: CleanSetupReturn<R>[K] extends StateRef<infer V> ? V : never;
};

export type SetupReadonlyState<R> = Readonly<{
  [K in keyof CleanSetupReturn<R> as CleanSetupReturn<R>[K] extends StateRef<unknown> | ListRef<object, ListKey> ? K : never]:
    CleanSetupReturn<R>[K] extends StateRef<infer V> ? Immutable<V> :
    CleanSetupReturn<R>[K] extends ListRef<infer T, infer K2> ? ListView<T, K2> :
    never;
}>;

type UnwrapSetupMember<V> =
  V extends StateRef<infer T> ? Immutable<T> :
  V extends ListRef<infer T, infer K> ? ListView<T, K> :
  V extends DerivedRef<infer T> ? Immutable<T> :
  V;

type SetupMembers<R> = {
  readonly [K in keyof CleanSetupReturn<R>]: UnwrapSetupMember<CleanSetupReturn<R>[K]>;
};

type SetupPatch<R, T> = Partial<SetupStateFields<R>> | ((state: SetupStateFields<R>) => T);

export type SetupStoreMethods<R> = {
  readonly $id: string;
  readonly $state: SetupReadonlyState<R>;
  $patch<T>(update: (state: SetupStateFields<R>) => T): T;
  $patch(update: Partial<SetupStateFields<R>>): void;
  $patch<T>(update: SetupPatch<R, T>): T | void;
  $reset(): void;
  $subscribe<T>(listener: (state: SetupReadonlyState<R>) => Synchronous<T>): () => void;
};

export type SetupStore<R extends Record<string, unknown>> = SetupMembers<R> & SetupStoreMethods<R>;

function cloneInitialValue<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value === null || typeof value !== "object") return value;
  const obj = value as object;
  if (seen.has(obj)) return seen.get(obj) as T;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(obj, copy);
    for (let i = 0; i < value.length; i++) copy[i] = cloneInitialValue(value[i], seen);
    return copy as T;
  }
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(obj, copy);
    for (const [k, v] of value.entries()) copy.set(k, cloneInitialValue(v, seen));
    return copy as T;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(obj, copy);
    for (const v of value.values()) copy.add(cloneInitialValue(v, seen));
    return copy as T;
  }
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (
    isTypedArray(value)
    || value instanceof DataView
    || value instanceof ArrayBuffer
    || (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer)
  ) {
    return cloneValue(value);
  }
  if (isPlainObject(value)) {
    const copy = Object.create(Object.getPrototypeOf(value)) as Record<PropertyKey, unknown>;
    seen.set(obj, copy);
    const descs = Object.getOwnPropertyDescriptors(value);
    for (const key of Reflect.ownKeys(descs)) {
      const desc = descs[key as keyof typeof descs] as PropertyDescriptor;
      if ("value" in desc) {
        Object.defineProperty(copy, key, {
          value: cloneInitialValue(desc.value, seen),
          enumerable: Boolean(desc.enumerable),
          writable: true,
          configurable: true
        });
      } else {
        Object.defineProperty(copy, key, {
          get: desc.get,
          set: desc.set,
          enumerable: Boolean(desc.enumerable),
          configurable: true
        });
      }
    }
    return copy as T;
  }
  return value;
}

function freezeFieldValue<T>(value: T): T {
  return freezeDeep(unwrapDeep(value));
}

export function createSetupStore<R extends Record<string, unknown>>(
  id: string,
  setup: () => R
): StoreInstance<SetupStore<R>, SetupStore<R>> {
  const collector: SetupCollector = { refs: [], deriveds: [], lists: [] };
  const prevSetup = activeSetup;
  activeSetup = collector;
  let returned: R;
  try {
    returned = runWithListCollector(collector.lists, () => setup());
    requireSynchronous(returned, `[${id}] Setup store factory`);
  } finally {
    activeSetup = prevSetup;
  }

  if (!isPlainObject(returned)) {
    throw new TypeError(`[${id}] Setup store factory must return a plain object`);
  }

  const publicStateKeys: string[] = [];
  const publicListKeys: string[] = [];
  const allRootKeys: (string | symbol)[] = [];
  const initialEntries = new Map<string | symbol, unknown>();
  const refToKey = new Map<InternalStateRef, string | symbol>();
  const listRefToKey = new Map<InternalListRef, string | symbol>();
  const spreadParents = new Map<InternalStateRef, Map<string, string | symbol>>();
  const derivedByKey = new Map<string, InternalDerivedRef>();
  const actionsByKey = new Map<string, (...args: never[]) => unknown>();
  const constantsByKey = new Map<string, unknown>();

  for (const [key, member] of Object.entries(returned)) {
    if (RESERVED_NAMES.has(key) || BLOCKED_KEYS.has(key) || key in Object.prototype) {
      throw new TypeError(`[${id}] Invalid or duplicate store key: ${key}`);
    }
    if (isStateRef(member)) {
      if (refToKey.has(member)) {
        throw new TypeError(`[${id}] State ref cannot be exported under multiple keys (${key})`);
      }
      publicStateKeys.push(key);
      allRootKeys.push(key);
      refToKey.set(member, key);
      if (member.parent && member.fieldKey) {
        let map = spreadParents.get(member.parent);
        if (!map) spreadParents.set(member.parent, map = new Map());
        map.set(member.fieldKey, key);
      }
      initialEntries.set(key, cloneInitialValue(unwrapDeep(member.read())));
    } else if (isListRef(member)) {
      if (listRefToKey.has(member)) {
        throw new TypeError(`[${id}] List ref cannot be exported under multiple keys (${key})`);
      }
      publicListKeys.push(key);
      allRootKeys.push(key);
      listRefToKey.set(member, key);
    } else if (isDerivedRef(member)) {
      derivedByKey.set(key, member);
    } else if (typeof member === "function") {
      actionsByKey.set(key, member as (...args: never[]) => unknown);
    } else {
      constantsByKey.set(key, member);
    }
  }

  // Reject split-brain dual exports where both a grouped state() parent AND its spread fields are returned.
  for (const parentRef of spreadParents.keys()) {
    if (refToKey.has(parentRef)) {
      throw new TypeError(`[${id}] Grouped state ref cannot be exported both namespaced and spread`);
    }
  }

  // Bind any internal (unreturned) state() or list() cells to private symbol slots so they remain reactive.
  let privateSeq = 0;
  for (const ref of collector.refs) {
    if (refToKey.has(ref) || spreadParents.has(ref)) continue;
    const privKey = Symbol(`${id}.private.${privateSeq++}`);
    allRootKeys.push(privKey);
    refToKey.set(ref, privKey);
    initialEntries.set(privKey, cloneInitialValue(unwrapDeep(ref.read())));
  }
  for (const listRef of collector.lists) {
    if (listRefToKey.has(listRef)) continue;
    const privKey = Symbol(`${id}.list.${privateSeq++}`);
    allRootKeys.push(privKey);
    listRefToKey.set(listRef, privKey);
  }

  // For spread grouped state objects, back ALL remaining own keys (including "value" or omitted fields) with private slots.
  for (const [parentRef, fieldToRootKey] of spreadParents.entries()) {
    const parentVal = parentRef.read();
    if (!isPlainObject(parentVal)) continue;
    for (const fieldKey of Object.keys(parentVal)) {
      if (fieldToRootKey.has(fieldKey) || BLOCKED_KEYS.has(fieldKey)) continue;
      const privKey = Symbol(`${id}.group.${fieldKey}.${privateSeq++}`);
      allRootKeys.push(privKey);
      const childRef = parentRef.groupChildren?.get(fieldKey);
      if (childRef) refToKey.set(childRef, privKey);
      fieldToRootKey.set(fieldKey, privKey);
      initialEntries.set(privKey, cloneInitialValue(unwrapDeep(parentVal[fieldKey])));
    }
  }

  const listEngines = new Map<string | symbol, ListEngine>();
  const listChannels = new Map<PropertyKey, ListChannel>();
  let reactorRef: ReturnType<typeof createReactor<SetupReadonlyState<R>>> | undefined;

  for (const [listRef, key] of listRefToKey.entries()) {
    const engine = createListEngine(
      listRef.initialItems,
      listRef.options,
      (nextNode) => {
        reactorRef?.writeKey(key, nextNode);
      },
      (fn) => (reactorRef ? reactorRef.batch(fn) : fn())
    );
    listRef.bind(engine);
    listEngines.set(key, engine);
    if (typeof key === "string") {
      listChannels.set(key, engine.channel);
    }
  }

  function pinListNodes(root: Record<string | symbol, unknown>): void {
    for (const [key, eng] of listEngines.entries()) {
      const node = root[key] as ListDeltaNode | undefined;
      if (node) eng.pinNode(node);
    }
  }

  function freezeStateRoot(next: Record<string | symbol, unknown>): Record<string | symbol, unknown> {
    for (const key of allRootKeys) {
      if (!listEngines.has(key)) {
        next[key] = freezeFieldValue(next[key]);
      }
    }
    return next;
  }

  function buildInitialRoot(): Record<string | symbol, unknown> {
    const root: Record<string | symbol, unknown> = {};
    for (const key of allRootKeys) {
      const listEng = listEngines.get(key);
      if (listEng) {
        root[key] = listEng.readSnapshot();
      } else {
        root[key] = freezeFieldValue(cloneInitialValue(initialEntries.get(key)));
      }
    }
    return root;
  }

  function extractPublicState(root: Record<string | symbol, unknown>): SetupReadonlyState<R> {
    pinListNodes(root);
    const pub: Record<string, unknown> = {};
    for (const key of publicStateKeys) {
      pub[key] = wrapReadOnly(freezeFieldValue(root[key]));
    }
    for (const key of publicListKeys) {
      const eng = listEngines.get(key)!;
      const node = root[key] as ListDeltaNode;
      Object.defineProperty(pub, key, {
        enumerable: true,
        configurable: false,
        get: () => eng.createView(node)
      });
    }
    return Object.freeze(pub) as SetupReadonlyState<R>;
  }

  const reactor = createReactor<SetupReadonlyState<R>>(
    id,
    buildInitialRoot(),
    allRootKeys,
    extractPublicState,
    () => {
      let firstError: { error: unknown } | undefined;
      for (const eng of listEngines.values()) {
        try {
          eng.flushPending();
        } catch (error) {
          firstError ??= { error };
        }
      }
      if (firstError) throw firstError.error;
    }
  );
  reactorRef = reactor;

  // Wrap host.commitRoot so all CoW mutations (including private slots) freeze modified paths cleanly.
  const reactiveHost: ReactiveHost = {
    readRoot: reactor.host.readRoot,
    commitRoot: (next) => reactor.host.commitRoot(freezeStateRoot(next)),
    batch: reactor.host.batch
  };

  let hydrationRoot = typeof window === "undefined" ? undefined : reactor.readState();
  if (hydrationRoot) pinListNodes(hydrationRoot);
  let viewedRoot: Record<string | symbol, unknown> | undefined;
  let view: SetupStore<R>;
  let hydrationView: SetupStore<R> | undefined;
  let activeDerivedRoot: Record<string | symbol, unknown> | undefined;
  const derivedCache = new WeakMap<object, Map<InternalDerivedRef, unknown>>();
  const reactive = new ReactiveCache();

  function evaluateDerived<T>(ref: InternalDerivedRef<T>, targetRoot?: Record<string | symbol, unknown>): Immutable<T> {
    const draft = reactor.readDraft();
    const basis = targetRoot ?? activeDerivedRoot ?? draft ?? reactor.readState();
    const cacheable = basis !== draft;

    if (cacheable) {
      let cache = derivedCache.get(basis);
      if (!cache) derivedCache.set(basis, cache = new Map());
      if (cache.has(ref)) return cache.get(ref) as Immutable<T>;
      const prev = activeDerivedRoot;
      activeDerivedRoot = basis;
      try {
        const val = wrapReadOnly(freezeFieldValue(ref.compute())) as Immutable<T>;
        cache.set(ref, val);
        return val;
      } finally {
        activeDerivedRoot = prev;
      }
    }

    const prev = activeDerivedRoot;
    activeDerivedRoot = basis;
    try {
      return wrapReadOnly(freezeFieldValue(ref.compute())) as Immutable<T>;
    } finally {
      activeDerivedRoot = prev;
    }
  }

  function writeStateSlot(key: string | symbol, value: unknown): void {
    reactor.writeKey(key, freezeFieldValue(value));
  }

  // Bind state() refs: inside derived() they read deeply read-only snapshots; inside mutations they return writable CoW proxies.
  for (const [ref, key] of refToKey.entries()) {
    ref.read = () => {
      if (activeDerivedRoot) {
        return wrapReadOnly(freezeFieldValue(activeDerivedRoot[key]));
      }
      return reactive.wrapLive(reactiveHost, [key]);
    };
    ref.write = (next: unknown) => writeStateSlot(key, next);

    if (ref.groupChildren) {
      for (const [fieldKey, childRef] of ref.groupChildren.entries()) {
        childRef.read = () => {
          if (activeDerivedRoot) {
            const obj = activeDerivedRoot[key] as Record<string, unknown> | undefined;
            return wrapReadOnly(freezeFieldValue(obj?.[fieldKey]));
          }
          return reactive.wrapLive(reactiveHost, [key, fieldKey]);
        };
        childRef.write = (next: unknown) => {
          const obj = reactor.readRoot()[key];
          if (isPlainObject(obj)) {
            writeStateSlot(key, { ...obj, [fieldKey]: unwrapDeep(next) });
          }
        };
      }
    }
  }

  // Bind spread parent state({ ... }) objects so `s.value.loading = true` mutates the flattened field slot directly.
  for (const [parentRef, fieldToRootKey] of spreadParents.entries()) {
    const proxy = new Proxy({} as Record<string, unknown>, {
      get: (_t, prop) => {
        if (typeof prop !== "string") return undefined;
        const slot = fieldToRootKey.get(prop);
        if (slot === undefined) return undefined;
        if (activeDerivedRoot) return wrapReadOnly(freezeFieldValue(activeDerivedRoot[slot]));
        return reactive.wrapLive(reactiveHost, [slot]);
      },
      set: (_t, prop, value) => {
        if (typeof prop !== "string") return false;
        const slot = fieldToRootKey.get(prop);
        if (slot === undefined) return false;
        writeStateSlot(slot, value);
        return true;
      },
      has: (_t, prop) => typeof prop === "string" && fieldToRootKey.has(prop),
      ownKeys: () => Array.from(fieldToRootKey.keys()),
      getOwnPropertyDescriptor: (_t, prop) => {
        if (typeof prop !== "string" || !fieldToRootKey.has(prop)) return undefined;
        const slot = fieldToRootKey.get(prop)!;
        const val = activeDerivedRoot ? activeDerivedRoot[slot] : reactor.readRoot()[slot];
        return { configurable: true, enumerable: true, writable: true, value: val };
      }
    });
    parentRef.read = () => {
      if (activeDerivedRoot) {
        const snapObj: Record<string, unknown> = {};
        for (const [fieldKey, slot] of fieldToRootKey.entries()) {
          snapObj[fieldKey] = wrapReadOnly(freezeFieldValue(activeDerivedRoot[slot]));
        }
        return Object.freeze(snapObj);
      }
      return proxy;
    };
    parentRef.write = (nextObj: unknown) => {
      if (!isPlainObject(nextObj)) {
        throw new TypeError(`[${id}] Spread state group replacement must be a plain object`);
      }
      reactor.batch(() => {
        for (const [fieldKey, slot] of fieldToRootKey.entries()) {
          if (Object.hasOwn(nextObj, fieldKey)) {
            writeStateSlot(slot, nextObj[fieldKey]);
          }
        }
      });
    };
  }

  // Bind ALL list() read accessors (value, byId, has, ids, length) to respect activeDerivedRoot (strictly read-only during derived()).
  for (const [listRef, key] of listRefToKey.entries()) {
    const eng = listEngines.get(key)!;
    const readActiveNode = (): ListDeltaNode => activeDerivedRoot
      ? (activeDerivedRoot[key] as ListDeltaNode)
      : eng.readSnapshot();

    Object.defineProperties(listRef, {
      value: {
        enumerable: false,
        get: () => eng.createView(readActiveNode())
      },
      ids: {
        enumerable: false,
        get: () => activeDerivedRoot ? eng.readIdsFromNode(activeDerivedRoot[key] as ListDeltaNode) : eng.readIds()
      },
      length: {
        enumerable: false,
        get: () => activeDerivedRoot ? eng.readIdsFromNode(activeDerivedRoot[key] as ListDeltaNode).length : eng.readLength()
      },
      byId: {
        enumerable: false,
        value: (itemId: ListKey) => activeDerivedRoot
          ? eng.readKeyFromNode(activeDerivedRoot[key] as ListDeltaNode, itemId)
          : eng.readWritableItem(itemId)
      },
      has: {
        enumerable: false,
        value: (itemId: ListKey) => activeDerivedRoot
          ? eng.hasKeyInNode(activeDerivedRoot[key] as ListDeltaNode, itemId)
          : eng.has(itemId)
      }
    });
  }

  for (const ref of collector.deriveds) {
    ref.read = () => evaluateDerived(ref);
  }

  // Writable draft proxy used ONLY inside explicit $patch((draft) => ...) calls.
  const patchDraft: Record<string, unknown> = {};
  for (const key of publicStateKeys) {
    Object.defineProperty(patchDraft, key, {
      enumerable: true,
      get: () => reactive.wrapLive(reactiveHost, [key]),
      set: (value: unknown) => writeStateSlot(key, value)
    });
  }
  Object.seal(patchDraft);

  function patch<T>(update: SetupPatch<R, T>): T | void {
    if (typeof update === "function") {
      return reactor.batch(() => update(patchDraft as SetupStateFields<R>));
    }
    if (!isPlainObject(update)) {
      throw new TypeError(`[${id}] $patch() expects a plain object or updater function`);
    }
    const updates = Object.keys(update);
    for (const key of updates) {
      if (!publicStateKeys.includes(key)) throw new TypeError(`[${id}] Unknown state key: ${String(key)}`);
    }
    reactor.batch(() => {
      for (const key of updates) writeStateSlot(key, toRaw((update as Record<string, unknown>)[key]));
    });
  }

  function reset(): void {
    reactor.batch(() => {
      for (const eng of listEngines.values()) eng.reset();
      reactor.commitRoot(buildInitialRoot());
    });
  }

  const methods: Record<string, unknown> = {
    $id: id,
    $patch: patch,
    $reset: reset,
    $subscribe: reactor.subscribe
  };
  const trackedKeys = new Set<PropertyKey>([...publicStateKeys, ...publicListKeys]);

  for (const [key, ref] of derivedByKey.entries()) {
    trackedKeys.add(key);
    Object.defineProperty(methods, key, {
      enumerable: true,
      get(this: unknown) {
        const snapRoot = snapshotToRoot.get(this as object);
        return snapRoot ? evaluateDerived(ref, snapRoot) : evaluateDerived(ref);
      }
    });
  }

  for (const [key, fn] of actionsByKey.entries()) {
    Object.defineProperty(methods, key, {
      enumerable: true,
      value: (...args: never[]) => reactor.batch(() => fn(...args))
    });
  }

  for (const [key, val] of constantsByKey.entries()) {
    Object.defineProperty(methods, key, { enumerable: true, value: val });
  }
  Object.freeze(methods);

  const snapshotToRoot = new WeakMap<object, Record<string | symbol, unknown>>();

  const store = Object.create(methods) as SetupStore<R>;
  Object.defineProperty(store, "$state", {
    get: () => {
      const draft = reactor.readDraft();
      return draft ? extractPublicState(draft) : reactor.readPublic();
    }
  });
  for (const key of publicStateKeys) {
    Object.defineProperty(store, key, {
      enumerable: true,
      configurable: false,
      get: () => wrapReadOnly(freezeFieldValue(reactor.readRoot()[key]))
    });
  }
  for (const key of publicListKeys) {
    const eng = listEngines.get(key)!;
    Object.defineProperty(store, key, {
      enumerable: true,
      configurable: false,
      get: () => eng.createView(eng.readSnapshot())
    });
  }
  Object.freeze(store);

  function createSnapshot(root: Record<string | symbol, unknown>): SetupStore<R> {
    pinListNodes(root);
    const next = Object.create(methods) as SetupStore<R>;
    snapshotToRoot.set(next, root);
    Object.defineProperty(next, "$state", {
      value: root === reactor.readState() ? reactor.readPublic() : extractPublicState(root),
      configurable: false
    });
    for (const key of publicStateKeys) {
      const frozenVal = wrapReadOnly(freezeFieldValue(root[key]));
      Object.defineProperty(next, key, {
        enumerable: true,
        configurable: false,
        value: frozenVal
      });
    }
    for (const key of publicListKeys) {
      const eng = listEngines.get(key)!;
      const node = root[key] as ListDeltaNode;
      Object.defineProperty(next, key, {
        enumerable: true,
        configurable: false,
        get: () => eng.createView(node)
      });
    }
    Object.freeze(next);
    return next;
  }

  function getSnapshot(): SetupStore<R> {
    const cur = reactor.readState();
    if (viewedRoot !== cur) {
      view = createSnapshot(cur);
      viewedRoot = cur;
    }
    return view;
  }

  function captureSeed(): void {
    if (hydrationRoot) {
      hydrationRoot = reactor.readState();
      pinListNodes(hydrationRoot);
      hydrationView = undefined;
    }
  }

  function getServerSnapshot(): SetupStore<R> {
    if (!hydrationRoot) return getSnapshot();
    return hydrationView ??= reactor.readState() === hydrationRoot ? getSnapshot() : createSnapshot(hydrationRoot);
  }

  function readListKeyServer(listKey: PropertyKey, idKey: ListKey): unknown {
    const eng = listEngines.get(listKey as string | symbol);
    if (!eng) return undefined;
    const root = hydrationRoot ?? reactor.readState();
    const node = root[listKey as string | symbol] as ListDeltaNode;
    return eng.readKeyFromNode(node, idKey);
  }

  function readListIdsServer(listKey: PropertyKey): readonly ListKey[] {
    const eng = listEngines.get(listKey as string | symbol);
    if (!eng) return Object.freeze([]);
    const root = hydrationRoot ?? reactor.readState();
    const node = root[listKey as string | symbol] as ListDeltaNode;
    return eng.readIdsFromNode(node);
  }

  return {
    store,
    getSnapshot,
    getServerSnapshot,
    captureSeed,
    subscribe: (listener: () => void) => reactor.subscribe(listener),
    trackedKeys,
    listChannels: listChannels.size > 0 ? listChannels : undefined,
    readListKeyServer: listChannels.size > 0 ? readListKeyServer : undefined,
    readListIdsServer: listChannels.size > 0 ? readListIdsServer : undefined
  };
}

// Keyed, optionally auto-sorted reactive list primitive for @susanbdev/state.
// Eliminates index juggling, splice/slice, and spread boilerplate:
// - O(1) in-place item replacement by ID without touching sibling references or list order
// - O(log n) binary-search insertion and automatic repositioning when sort keys change
// - O(1) per-ID and order-only subscription channels for frame-perfect React re-renders
// - Reverse-delta persistent snapshots with bounded chain depth so historical $state & SSR seeds stay immutable

import type { Immutable } from "./immutable.js";
import {
  applyDraftMutation, cloneIncoming, freezeDeep, isPlainObject, PRESERVE_READONLY_SYMBOL, ReactiveCache, toRaw, unwrapDeep, wrapReadOnly,
  type ReactiveHost
} from "./reactive.js";

export type ListKey = string | number;

type KeyProperty<T, K extends ListKey> = {
  [P in keyof T]: T[P] extends K ? P : never;
}[keyof T];

export type ListOptions<T, K extends ListKey = ListKey> = {
  key?: ((item: T) => K) | KeyProperty<T, K>;
  sort?: (a: T, b: T) => number;
};

export const LIST_REF_SYMBOL = Symbol("vespoli.state.listRef");
export const LIST_CHANNEL_SYMBOL = Symbol("vespoli.state.listChannel");
const MAX_DELTA_CHAIN = 64;

export type ListChannel = {
  subscribeKey(id: ListKey, listener: () => void): () => void;
  subscribeOrder(listener: () => void): () => void;
  readKey(id: ListKey): unknown;
  readIds(): readonly ListKey[];
};

export type ListView<T, K extends ListKey = ListKey> = readonly Immutable<T>[] & {
  readonly ids: readonly K[];
  readonly size: number;
  byId(id: K): Immutable<T> | undefined;
  has(id: K): boolean;
};

export type ListRef<T extends object, K extends ListKey = ListKey> = {
  readonly [LIST_REF_SYMBOL]: true;
  readonly value: ListView<T, K>;
  readonly ids: readonly K[];
  readonly length: number;
  byId(id: K): T | undefined;
  has(id: K): boolean;
  set(items: Iterable<T>): void;
  upsert(item: T): void;
  upsertMany(items: Iterable<T>): void;
  update(id: K, patch: Partial<T> | ((draft: T) => void)): boolean;
  remove(id: K): boolean;
  clear(): void;
};

type UndoEntry<T> = {
  had: boolean;
  prev: Immutable<T> | undefined;
};

export type ListDeltaNode<T = object, K extends ListKey = ListKey> = {
  ids: readonly K[];
  observed: boolean;
  chainDepth: number;
  cachedView?: ListView<T, K>;
  delta?: {
    changed?: Map<K, UndoEntry<T>>;
    full?: Map<K, Immutable<T>>;
    next: ListDeltaNode<T, K>;
  };
};

export type InternalListRef<T extends object = object, K extends ListKey = ListKey> = ListRef<T, K> & {
  readonly initialItems: readonly T[];
  readonly options: ListOptions<T, K>;
  bind(engine: ListEngine<T, K>): void;
};

export type ListEngine<T extends object = object, K extends ListKey = ListKey> = {
  readonly channel: ListChannel;
  readSnapshot(): ListDeltaNode<T, K>;
  pinNode(node: ListDeltaNode<T, K>): void;
  createView(node: ListDeltaNode<T, K>): ListView<T, K>;
  readKeyFromNode(node: ListDeltaNode<T, K>, id: K): Immutable<T> | undefined;
  hasKeyInNode(node: ListDeltaNode<T, K>, id: K): boolean;
  readIdsFromNode(node: ListDeltaNode<T, K>): readonly K[];
  readWritableItem(id: K): T | undefined;
  has(id: K): boolean;
  readIds(): readonly K[];
  readLength(): number;
  set(items: Iterable<T>): void;
  upsert(item: T): void;
  upsertMany(items: Iterable<T>): void;
  update(id: K, patch: Partial<T> | ((draft: T) => void)): boolean;
  remove(id: K): boolean;
  clear(): void;
  reset(): void;
  flushPending(): void;
};

function normalizeItemKey(raw: unknown): ListKey {
  if (typeof raw === "string") {
    if (raw.length === 0) throw new TypeError("List item key must be a non-empty string or finite number");
    return raw;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Object.is(raw, -0) ? 0 : raw;
  }
  throw new TypeError("List item key must be a non-empty string or finite number");
}

function normalizeLookupKey<K extends ListKey>(raw: K): K {
  const unwrapped = toRaw(raw);
  if (typeof unwrapped === "number" && Object.is(unwrapped, -0)) return 0 as K;
  return unwrapped;
}

function buildKeyExtractor<T extends object, K extends ListKey>(options: ListOptions<T, K>): (item: T) => K {
  const opt = options.key;
  if (typeof opt === "function") {
    return (item: T) => normalizeItemKey(opt(item)) as K;
  }
  const prop = (opt ?? "id") as keyof T;
  return (item: T) => {
    if (item === null || typeof item !== "object") {
      throw new TypeError("List items must be objects");
    }
    return normalizeItemKey(item[prop]) as K;
  };
}

function findInsertIndex<T, K extends ListKey>(
  ids: readonly K[],
  records: Map<K, Immutable<T>>,
  item: T,
  sort: (a: T, b: T) => number
): number {
  let lo = 0;
  let hi = ids.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const midItem = records.get(ids[mid]!) as T;
    if (sort(midItem, item) <= 0) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export function createListEngine<T extends object, K extends ListKey>(
  initialItems: readonly T[],
  options: ListOptions<T, K>,
  onCommit: (nextNode: ListDeltaNode<T, K>) => void,
  batch: <R>(fn: () => R) => R
): ListEngine<T, K> {
  const extractKey = buildKeyExtractor(options);
  const sortFn = options.sort;

  let records = new Map<K, Immutable<T>>();
  let indexById = new Map<K, number>();
  let mutableIds: K[] = [];
  let frozenIds: readonly K[] = Object.freeze([]);
  let currentNode: ListDeltaNode<T, K> = { ids: frozenIds, observed: false, chainDepth: 0 };

  const keyListeners = new Map<ListKey, Set<() => void>>();
  const orderListeners = new Set<() => void>();

  let pendingKeys: Set<K> | undefined;
  let pendingOrder = false;

  function freezeItem(item: T): Immutable<T> {
    if (item === null || typeof item !== "object") {
      throw new TypeError("List items must be objects");
    }
    const clean = cloneIncoming(item);
    return freezeDeep(clean) as Immutable<T>;
  }

  function rebuildIndexFrom(startIdx: number): void {
    for (let i = startIdx; i < mutableIds.length; i++) {
      indexById.set(mutableIds[i]!, i);
    }
  }

  const seededInitial: Immutable<T>[] = initialItems.map((item) => freezeItem(item));

  function populateInitial(items: Iterable<T>): void {
    records = new Map();
    indexById = new Map();
    mutableIds = [];
    for (const rawItem of items) {
      const frozen = freezeItem(rawItem);
      const id = extractKey(frozen as T);
      if (records.has(id)) {
        records.set(id, frozen);
      } else {
        records.set(id, frozen);
        mutableIds.push(id);
      }
    }
    if (sortFn) {
      mutableIds.sort((a, b) => sortFn(records.get(a) as T, records.get(b) as T));
    }
    rebuildIndexFrom(0);
    frozenIds = Object.freeze(mutableIds.slice());
    currentNode = { ids: frozenIds, observed: false, chainDepth: 0 };
  }

  populateInitial(seededInitial as unknown as T[]);

  function readFromNode(node: ListDeltaNode<T, K>, id: K): Immutable<T> | undefined {
    const key = normalizeLookupKey(id);
    let cursor = node;
    while (cursor.delta) {
      const d = cursor.delta;
      if (d.full) return d.full.get(key);
      if (d.changed && d.changed.has(key)) {
        const entry = d.changed.get(key)!;
        return entry.had ? entry.prev : undefined;
      }
      cursor = d.next;
    }
    return records.get(key);
  }

  function hasInNode(node: ListDeltaNode<T, K>, id: K): boolean {
    const key = normalizeLookupKey(id);
    let cursor = node;
    while (cursor.delta) {
      const d = cursor.delta;
      if (d.full) return d.full.has(key);
      if (d.changed && d.changed.has(key)) {
        return d.changed.get(key)!.had;
      }
      cursor = d.next;
    }
    return records.has(key);
  }

  function notifyKeyListeners(changedIds: Iterable<K>, orderChanged: boolean): void {
    let firstError: { error: unknown } | undefined;
    for (const id of changedIds) {
      const set = keyListeners.get(id);
      if (!set || set.size === 0) continue;
      for (const listener of Array.from(set)) {
        try {
          listener();
        } catch (error) {
          firstError ??= { error };
        }
      }
    }
    if (orderChanged && orderListeners.size > 0) {
      for (const listener of Array.from(orderListeners)) {
        try {
          listener();
        } catch (error) {
          firstError ??= { error };
        }
      }
    }
    if (firstError) throw firstError.error;
  }

  function advanceNode(
    changedMap: Map<K, UndoEntry<T>> | undefined,
    fullBackup: Map<K, Immutable<T>> | undefined,
    orderChanged: boolean
  ): void {
    if (orderChanged) {
      frozenIds = Object.freeze(mutableIds.slice());
    }
    const useFull = Boolean(fullBackup);
    const keepObserved = currentNode.observed && !useFull;
    const nextNode: ListDeltaNode<T, K> = {
      ids: frozenIds,
      observed: keepObserved,
      chainDepth: keepObserved ? currentNode.chainDepth + 1 : 0
    };
    if (currentNode.observed) {
      currentNode.delta = fullBackup
        ? { full: fullBackup, next: nextNode }
        : { changed: changedMap, next: nextNode };
    }
    currentNode = nextNode;
  }

  function flushPending(): void {
    if (!pendingKeys && !pendingOrder) return;
    const ids = pendingKeys ?? new Set<K>();
    const ord = pendingOrder;
    pendingKeys = undefined;
    pendingOrder = false;
    notifyKeyListeners(ids, ord);
  }

  function commitMutation(
    changedIds: K[],
    orderChanged: boolean,
    undoMap?: Map<K, UndoEntry<T>>,
    fullBackup?: Map<K, Immutable<T>>
  ): void {
    advanceNode(undoMap, fullBackup, orderChanged);
    pendingKeys ??= new Set();
    for (const id of changedIds) pendingKeys.add(id);
    if (orderChanged) pendingOrder = true;
    onCommit(currentNode);
  }

  function shouldTakeFullBackup(): boolean {
    return currentNode.observed && currentNode.chainDepth >= MAX_DELTA_CHAIN;
  }

  function isInSortPosition(idx: number, item: T): boolean {
    if (!sortFn) return true;
    if (idx > 0) {
      const left = records.get(mutableIds[idx - 1]!) as T;
      if (sortFn(left, item) > 0) return false;
    }
    if (idx + 1 < mutableIds.length) {
      const right = records.get(mutableIds[idx + 1]!) as T;
      if (sortFn(item, right) > 0) return false;
    }
    return true;
  }

  function upsertOne(item: T): void {
    const frozen = freezeItem(item);
    const id = extractKey(frozen as T);
    const existed = records.has(id);
    const prev = records.get(id);
    if (existed && Object.is(prev, frozen)) return;

    const fullBackup = shouldTakeFullBackup() ? new Map(records) : undefined;
    const undo = !fullBackup && currentNode.observed
      ? new Map<K, UndoEntry<T>>([[id, { had: existed, prev }]])
      : undefined;

    if (existed) {
      const oldIdx = indexById.get(id)!;
      records.set(id, frozen);
      if (isInSortPosition(oldIdx, frozen as T)) {
        commitMutation([id], false, undo, fullBackup);
        return;
      }
      mutableIds.splice(oldIdx, 1);
      const newIdx = findInsertIndex(mutableIds, records, frozen as T, sortFn!);
      mutableIds.splice(newIdx, 0, id);
      rebuildIndexFrom(Math.min(oldIdx, newIdx));
      commitMutation([id], true, undo, fullBackup);
      return;
    }

    records.set(id, frozen);
    if (sortFn) {
      const insertIdx = findInsertIndex(mutableIds, records, frozen as T, sortFn);
      mutableIds.splice(insertIdx, 0, id);
      rebuildIndexFrom(insertIdx);
    } else {
      const insertIdx = mutableIds.length;
      mutableIds.push(id);
      indexById.set(id, insertIdx);
    }
    commitMutation([id], true, undo, fullBackup);
  }

  function setItems(items: Iterable<T>): void {
    const fullBackup = currentNode.observed ? new Map(records) : undefined;
    const changed = new Set<K>();
    const nextRecords = new Map<K, Immutable<T>>();
    const nextIds: K[] = [];
    for (const rawItem of items) {
      const frozen = freezeItem(rawItem);
      const id = extractKey(frozen as T);
      if (nextRecords.has(id)) {
        nextRecords.set(id, frozen);
      } else {
        nextRecords.set(id, frozen);
        nextIds.push(id);
      }
    }
    if (sortFn) {
      nextIds.sort((a, b) => sortFn(nextRecords.get(a) as T, nextRecords.get(b) as T));
    }
    for (const [id, val] of nextRecords.entries()) {
      if (!records.has(id) || !Object.is(records.get(id), val)) changed.add(id);
    }
    for (const id of records.keys()) {
      if (!nextRecords.has(id)) changed.add(id);
    }
    const orderChanged = nextIds.length !== mutableIds.length || nextIds.some((id, i) => !Object.is(id, mutableIds[i]));
    if (changed.size === 0 && !orderChanged) return;

    records = nextRecords;
    mutableIds = nextIds;
    indexById = new Map();
    rebuildIndexFrom(0);
    commitMutation(Array.from(changed), orderChanged, undefined, fullBackup);
  }

  function upsertMany(items: Iterable<T>): void {
    batch(() => {
      for (const item of items) upsertOne(item);
    });
  }

  function updateItem(id: K, patch: Partial<T> | ((draft: T) => void)): boolean {
    const key = normalizeLookupKey(id);
    const existing = records.get(key);
    if (!existing) return false;

    let nextItem: T;
    if (typeof patch === "function") {
      nextItem = applyDraftMutation(existing as T, patch);
    } else if (isPlainObject(patch)) {
      const cleanPatch = unwrapDeep(patch);
      nextItem = { ...(existing as Record<string, unknown>), ...(cleanPatch as Record<string, unknown>) } as T;
    } else {
      throw new TypeError("list.update() patch must be a plain object or updater function");
    }

    if (Object.is(nextItem, existing)) return true;
    const nextKey = extractKey(nextItem);
    if (!Object.is(nextKey, key)) {
      batch(() => {
        removeItem(key);
        upsertOne(nextItem);
      });
      return true;
    }
    upsertOne(nextItem);
    return true;
  }

  function removeItem(id: K): boolean {
    const key = normalizeLookupKey(id);
    if (!records.has(key)) return false;
    const prev = records.get(key);
    const fullBackup = shouldTakeFullBackup() ? new Map(records) : undefined;
    const undo = !fullBackup && currentNode.observed
      ? new Map<K, UndoEntry<T>>([[key, { had: true, prev }]])
      : undefined;
    const idx = indexById.get(key)!;
    records.delete(key);
    indexById.delete(key);
    mutableIds.splice(idx, 1);
    rebuildIndexFrom(idx);
    commitMutation([key], true, undo, fullBackup);
    return true;
  }

  function clearItems(): void {
    if (mutableIds.length === 0) return;
    const fullBackup = currentNode.observed ? new Map(records) : undefined;
    const oldIds = mutableIds.slice();
    records = new Map();
    indexById = new Map();
    mutableIds = [];
    commitMutation(oldIds, true, undefined, fullBackup);
  }

  function resetItems(): void {
    setItems(seededInitial as unknown as T[]);
  }

  const channel: ListChannel = {
    subscribeKey(id: ListKey, listener: () => void): () => void {
      const key = normalizeLookupKey(id as K);
      let set = keyListeners.get(key);
      if (!set) {
        set = new Set();
        keyListeners.set(key, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) keyListeners.delete(key);
      };
    },
    subscribeOrder(listener: () => void): () => void {
      orderListeners.add(listener);
      return () => {
        orderListeners.delete(listener);
      };
    },
    readKey: (id: ListKey) => {
      const val = records.get(normalizeLookupKey(id as K));
      return val === undefined ? undefined : wrapReadOnly(val);
    },
    readIds: () => frozenIds
  };

  function createView(node: ListDeltaNode<T, K>): ListView<T, K> {
    node.observed = true;
    if (node.cachedView) return node.cachedView;

    const arr: Immutable<T>[] = new Array(node.ids.length);
    for (let i = 0; i < node.ids.length; i++) {
      const item = readFromNode(node, node.ids[i]!);
      arr[i] = item === undefined ? (undefined as unknown as Immutable<T>) : wrapReadOnly(item);
    }
    const view = arr as unknown as ListView<T, K>;
    Object.defineProperties(view, {
      [PRESERVE_READONLY_SYMBOL]: { value: true, enumerable: false },
      [LIST_CHANNEL_SYMBOL]: { value: channel, enumerable: false },
      ids: { value: node.ids, enumerable: false },
      size: { value: node.ids.length, enumerable: false },
      byId: {
        value: (id: K): Immutable<T> | undefined => {
          const val = readFromNode(node, id);
          return val === undefined ? undefined : wrapReadOnly(val);
        },
        enumerable: false
      },
      has: {
        value: (id: K): boolean => hasInNode(node, id),
        enumerable: false
      }
    });
    Object.freeze(view);
    node.cachedView = view;
    return view;
  }

  function readWritableItem(id: K): T | undefined {
    const key = normalizeLookupKey(id);
    if (!records.has(key)) return undefined;
    let activeKey = key;
    const itemHost: ReactiveHost = {
      readRoot: () => ({ item: records.get(activeKey) }),
      commitRoot: (next) => {
        const nextItem = next.item as T | undefined;
        if (nextItem === undefined) return;
        const nextKey = extractKey(nextItem);
        if (!Object.is(nextKey, activeKey)) {
          const prevKey = activeKey;
          activeKey = nextKey;
          batch(() => {
            removeItem(prevKey);
            upsertOne(nextItem);
          });
        } else {
          upsertOne(nextItem);
        }
      },
      batch: (fn) => batch(fn)
    };
    return new ReactiveCache().wrapLive<T>(itemHost, ["item"]);
  }

  return {
    channel,
    readSnapshot: () => {
      currentNode.observed = true;
      return currentNode;
    },
    pinNode: (node: ListDeltaNode<T, K>) => {
      node.observed = true;
    },
    createView,
    readKeyFromNode: (node: ListDeltaNode<T, K>, id: K) => {
      const val = readFromNode(node, id);
      return val === undefined ? undefined : wrapReadOnly(val);
    },
    hasKeyInNode: (node: ListDeltaNode<T, K>, id: K) => hasInNode(node, id),
    readIdsFromNode: (node: ListDeltaNode<T, K>) => node.ids,
    readWritableItem,
    has: (id: K) => records.has(normalizeLookupKey(id)),
    readIds: () => frozenIds,
    readLength: () => mutableIds.length,
    set: setItems,
    upsert: upsertOne,
    upsertMany,
    update: updateItem,
    remove: removeItem,
    clear: clearItems,
    reset: resetItems,
    flushPending
  };
}

let activeListCollector: InternalListRef[] | undefined;

export function runWithListCollector<R>(collector: InternalListRef[], fn: () => R): R {
  const prev = activeListCollector;
  activeListCollector = collector;
  try {
    return fn();
  } finally {
    activeListCollector = prev;
  }
}

export function isListRef(value: unknown): value is InternalListRef {
  return value !== null && typeof value === "object" && Boolean((value as Record<symbol, unknown>)[LIST_REF_SYMBOL]);
}

type DefaultListKey<T> = T extends { readonly id: infer ID extends ListKey } ? ID : ListKey;

export function list<T extends object, K extends ListKey = DefaultListKey<T>>(
  initial: Iterable<T> = [],
  options: ListOptions<T, K> = {}
): ListRef<T, K> {
  const initialItems = Array.from(initial);
  let bound: ListEngine<T, K> | undefined;

  function requireBound(): ListEngine<T, K> {
    if (!bound) {
      throw new TypeError("list() methods can only be called after defineStore() binds the store");
    }
    return bound;
  }

  const ref: InternalListRef<T, K> = {
    [LIST_REF_SYMBOL]: true,
    initialItems,
    options,
    bind(engine: ListEngine<T, K>) {
      bound = engine;
    },
    get value(): ListView<T, K> {
      const eng = requireBound();
      return eng.createView(eng.readSnapshot());
    },
    get ids(): readonly K[] {
      return requireBound().readIds();
    },
    get length(): number {
      return requireBound().readLength();
    },
    byId(id: K): T | undefined {
      return requireBound().readWritableItem(id);
    },
    has(id: K): boolean {
      return requireBound().has(id);
    },
    set(items: Iterable<T>): void {
      requireBound().set(items);
    },
    upsert(item: T): void {
      requireBound().upsert(item);
    },
    upsertMany(items: Iterable<T>): void {
      requireBound().upsertMany(items);
    },
    update(id: K, patch: Partial<T> | ((draft: T) => void)): boolean {
      return requireBound().update(id, patch);
    },
    remove(id: K): boolean {
      return requireBound().remove(id);
    },
    clear(): void {
      requireBound().clear();
    }
  };

  if (activeListCollector) {
    activeListCollector.push(ref as unknown as InternalListRef);
  }
  return ref;
}

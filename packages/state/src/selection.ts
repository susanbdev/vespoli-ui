import { useMemo, useRef, useSyncExternalStore } from "react";
import type { ListChannel, ListKey } from "./list.js";

export type Equality<T> = (left: T, right: T) => boolean;

export type SnapshotSource<Snap> = {
  getSnapshot: () => Snap;
  getServerSnapshot: () => Snap;
  subscribe: (listener: () => void) => () => void;
  readonly trackedKeys?: ReadonlySet<PropertyKey>;
  readonly listChannels?: ReadonlyMap<PropertyKey, ListChannel>;
  readonly readListKeyServer?: (listKey: PropertyKey, idKey: ListKey) => unknown;
  readonly readListIdsServer?: (listKey: PropertyKey) => readonly ListKey[];
};

type FastPlan =
  | { kind: "key"; listKey: PropertyKey; channel: ListChannel; id: ListKey }
  | { kind: "order"; listKey: PropertyKey; channel: ListChannel }
  | undefined;

type TrackedState<Snap> = {
  source: object | undefined;
  keys: Set<PropertyKey>;
  values: Map<PropertyKey, unknown>;
  allTracked: boolean;
  committed: boolean;
  snapBox: { current: Snap } | undefined;
};

type SelectorCache<Value> = {
  has: boolean;
  input: unknown;
  selector: unknown;
  output: Value;
};

const FAST_ESCAPE = Symbol("vespoli.state.fastEscape");

function createSilentSink(): unknown {
  const sink: unknown = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => "";
      return sink;
    },
    apply: () => sink
  });
  return sink;
}

const SILENT_SINK = createSilentSink();

function normalizeProbeKey(id: ListKey): ListKey {
  return typeof id === "number" && Object.is(id, -0) ? 0 : id;
}

function containsAnyRef(value: unknown, refs: ReadonlySet<unknown>, visited = new WeakSet<object>()): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false;
  if (refs.has(value)) return true;
  if (typeof value !== "object") return false;
  const obj = value as object;
  if (visited.has(obj)) return false;
  visited.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      if (containsAnyRef(obj[i], refs, visited)) return true;
    }
    return false;
  }
  if (obj instanceof Map) {
    for (const [k, v] of obj.entries()) {
      if (containsAnyRef(k, refs, visited) || containsAnyRef(v, refs, visited)) return true;
    }
    return false;
  }
  if (obj instanceof Set) {
    for (const v of obj.values()) {
      if (containsAnyRef(v, refs, visited)) return true;
    }
    return false;
  }
  const proto = Object.getPrototypeOf(obj);
  if (proto === Object.prototype || proto === null) {
    for (const key of Reflect.ownKeys(obj)) {
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (desc && "value" in desc && containsAnyRef(desc.value, refs, visited)) return true;
    }
  }
  return false;
}

function probeFastListPlan<Snap, Value>(
  source: SnapshotSource<Snap>,
  selector: ((snapshot: Snap) => Value) | undefined
): FastPlan {
  if (!selector || !source.listChannels || source.listChannels.size === 0) return undefined;

  let aborted = false;
  let listKey: PropertyKey | undefined;
  let matchedChannel: ListChannel | undefined;
  let op: "key" | "order" | undefined;
  let itemKey: ListKey | undefined;
  let calls = 0;
  const probeProxies = new Set<unknown>();

  const probeRoot = new Proxy({} as Record<PropertyKey, unknown>, {
    get(_t, prop) {
      const ch = source.listChannels!.get(prop);
      if (!ch) {
        aborted = true;
        return SILENT_SINK;
      }
      if (listKey !== undefined && listKey !== prop) {
        aborted = true;
        return SILENT_SINK;
      }
      listKey = prop;
      matchedChannel = ch;
      const listTarget: unknown[] = [];
      const probeList = new Proxy(listTarget as unknown as Record<PropertyKey, unknown>, {
        get(_lt, lProp) {
          if (lProp === "byId" || lProp === "has") {
            return (id: ListKey) => {
              calls++;
              if (calls > 1) {
                aborted = true;
                return SILENT_SINK;
              }
              op = "key";
              itemKey = id;
              const v = ch.readKey(id);
              return lProp === "has" ? v !== undefined : v;
            };
          }
          if (lProp === "ids" || lProp === "size") {
            calls++;
            if (calls > 1) {
              aborted = true;
              return SILENT_SINK;
            }
            op = "order";
            const ids = ch.readIds();
            return lProp === "size" ? ids.length : ids;
          }
          aborted = true;
          return SILENT_SINK;
        },
        has: () => { aborted = true; return false; },
        ownKeys: () => { aborted = true; return ["length"]; },
        getOwnPropertyDescriptor: (lt, p) => {
          aborted = true;
          return p === "length" ? Reflect.getOwnPropertyDescriptor(lt, "length") : undefined;
        },
        set: () => { aborted = true; return false; },
        deleteProperty: () => { aborted = true; return false; },
        defineProperty: () => { aborted = true; return false; },
        setPrototypeOf: () => { aborted = true; return false; }
      });
      probeProxies.add(probeList);
      return probeList;
    },
    has: () => { aborted = true; return false; },
    ownKeys: () => { aborted = true; return []; },
    getOwnPropertyDescriptor: () => { aborted = true; return undefined; },
    set: () => { aborted = true; return false; },
    deleteProperty: () => { aborted = true; return false; },
    defineProperty: () => { aborted = true; return false; },
    setPrototypeOf: () => { aborted = true; return false; }
  });
  probeProxies.add(probeRoot);

  let probeOut: Value;
  try {
    probeOut = selector(probeRoot as unknown as Snap);
  } catch {
    return undefined;
  }

  if (aborted || !matchedChannel || listKey === undefined || !op || calls !== 1) return undefined;
  if (containsAnyRef(probeOut, probeProxies)) return undefined;
  if (op === "key") {
    if (typeof itemKey !== "string" && !(typeof itemKey === "number" && Number.isFinite(itemKey))) {
      return undefined;
    }
    return { kind: "key", listKey, channel: matchedChannel, id: normalizeProbeKey(itemKey) };
  }
  return { kind: "order", listKey, channel: matchedChannel };
}

function createStrictFastFacade<Snap extends object>(
  fastKind: "key" | "order",
  fastListKey: PropertyKey,
  fastId: ListKey | undefined,
  readKey: (id: ListKey) => unknown,
  readIds: () => readonly ListKey[],
  readFallback: () => Snap,
  isActive: () => boolean
): { facade: Snap; proxies: ReadonlySet<unknown> } {
  const escapeOrRead = <R>(readLive: () => R): R => {
    if (isActive()) throw FAST_ESCAPE;
    return readLive();
  };

  const readLiveList = (): object => {
    const snap = readFallback() as Record<PropertyKey, unknown>;
    const v = snap[fastListKey];
    return v !== null && typeof v === "object" ? (v as object) : [];
  };

  const listProxy = new Proxy([] as unknown as Record<PropertyKey, unknown>, {
    get(_t, prop) {
      if (!isActive()) return Reflect.get(readLiveList(), prop);
      if (fastKind === "key" && (prop === "byId" || prop === "has")) {
        return (id: ListKey) => {
          if (!isActive()) {
            const live = readLiveList() as Record<string, (k: ListKey) => unknown>;
            return live[prop]!(id);
          }
          const norm = normalizeProbeKey(id);
          if (!Object.is(norm, fastId)) throw FAST_ESCAPE;
          const v = readKey(norm);
          return prop === "has" ? v !== undefined : v;
        };
      }
      if (fastKind === "order" && (prop === "ids" || prop === "size")) {
        const ids = readIds();
        return prop === "size" ? ids.length : ids;
      }
      throw FAST_ESCAPE;
    },
    has: (_t, prop) => escapeOrRead(() => Reflect.has(readLiveList(), prop)),
    ownKeys: (t) => escapeOrRead(() => {
      const live = readLiveList();
      if (Array.isArray(live)) (t as unknown as unknown[]).length = live.length;
      return Reflect.ownKeys(live);
    }),
    getOwnPropertyDescriptor: (t, prop) => escapeOrRead(() => {
      const live = readLiveList();
      if (prop === "length" && Array.isArray(live)) {
        (t as unknown as unknown[]).length = live.length;
        return Reflect.getOwnPropertyDescriptor(t, "length");
      }
      const desc = Reflect.getOwnPropertyDescriptor(live, prop);
      return desc ? { ...desc, configurable: true } : undefined;
    }),
    set: () => escapeOrRead(() => false),
    deleteProperty: () => escapeOrRead(() => false),
    defineProperty: () => escapeOrRead(() => false),
    setPrototypeOf: () => escapeOrRead(() => false)
  });

  const rootProxy = new Proxy({} as Record<PropertyKey, unknown>, {
    get(_t, prop) {
      if (!isActive()) return Reflect.get(readFallback(), prop);
      if (prop !== fastListKey) throw FAST_ESCAPE;
      return listProxy;
    },
    has: (_t, prop) => escapeOrRead(() => Reflect.has(readFallback(), prop)),
    ownKeys: () => escapeOrRead(() => Reflect.ownKeys(readFallback())),
    getOwnPropertyDescriptor: (_t, prop) => escapeOrRead(() => {
      const desc = Reflect.getOwnPropertyDescriptor(readFallback(), prop);
      return desc ? { ...desc, configurable: true } : undefined;
    }),
    set: () => escapeOrRead(() => false),
    deleteProperty: () => escapeOrRead(() => false),
    defineProperty: () => escapeOrRead(() => false),
    setPrototypeOf: () => escapeOrRead(() => false)
  });

  return {
    facade: rootProxy as unknown as Snap,
    proxies: new Set<unknown>([rootProxy, listProxy])
  };
}

/**
 * Unified React subscription hook supporting:
 * - Auto-tracked destructuring when `selector` is omitted (reads through a fresh snapshot box)
 * - Automatic O(1) per-ID and order-only subscriptions for `s.list.byId(id)` / `s.list.ids`,
 *   with automatic in-place upgrade to full store subscriptions if a conditional branch escapes
 * - Explicit selector functions with Object.is or custom equality and isolated client/SSR caches
 */
export function useStoreSelection<Snap extends object, Value>(
  source: SnapshotSource<Snap>,
  selector?: (snapshot: Snap) => Value,
  equal: Equality<Value> = Object.is
): Value {
  const latest = useRef({ selector, equal });
  latest.current = { selector, equal };

  const trackedRef = useRef<TrackedState<Snap>>({
    source: undefined,
    keys: new Set<PropertyKey>(),
    values: new Map<PropertyKey, unknown>(),
    allTracked: false,
    committed: false,
    snapBox: undefined
  });

  if (trackedRef.current.source !== source) {
    trackedRef.current = {
      source,
      keys: new Set<PropertyKey>(),
      values: new Map<PropertyKey, unknown>(),
      allTracked: false,
      committed: false,
      snapBox: undefined
    };
  }

  const fastPlan = probeFastListPlan(source, selector);
  const fastKind = fastPlan?.kind ?? "none";
  const fastListKey = fastPlan?.listKey;
  const fastChannel = fastPlan?.channel;
  const fastId = fastPlan?.kind === "key" ? fastPlan.id : undefined;

  const { subscribe, read, readServer } = useMemo(() => {
    const clientCache: SelectorCache<Value> = { has: false, input: undefined, selector: undefined, output: undefined as Value };
    const serverCache: SelectorCache<Value> = { has: false, input: undefined, selector: undefined, output: undefined as Value };

    // Delegating subscription allows seamless in-place upgrade from O(1) fast path to full store
    // if a conditional/short-circuit selector accesses another branch after a list update.
    let upgradedToFull = false;
    let activeListener: (() => void) | undefined;
    let activeUnsub: (() => void) | undefined;

    function attachFastOrFull(listener: () => void): () => void {
      if (!upgradedToFull && fastKind === "key" && fastChannel && fastId !== undefined) {
        return fastChannel.subscribeKey(fastId, listener);
      }
      if (!upgradedToFull && fastKind === "order" && fastChannel) {
        return fastChannel.subscribeOrder(listener);
      }
      return source.subscribe(listener);
    }

    function upgradeToFullSubscription(): void {
      if (upgradedToFull) return;
      upgradedToFull = true;
      clientCache.has = false;
      if (activeListener) {
        activeUnsub?.();
        activeUnsub = source.subscribe(activeListener);
      }
    }

    const activeSubscribe = (listener: () => void): (() => void) => {
      activeListener = listener;
      activeUnsub = attachFastOrFull(listener);
      return () => {
        activeUnsub?.();
        activeUnsub = undefined;
        activeListener = undefined;
      };
    };

    function buildTrackedProxy(snap: Snap, recordTracking: boolean): Value {
      if (!recordTracking) {
        return snap as unknown as Value;
      }
      const box = { current: snap };
      trackedRef.current.keys = new Set<PropertyKey>();
      trackedRef.current.values = new Map<PropertyKey, unknown>();
      trackedRef.current.allTracked = false;
      trackedRef.current.committed = true;
      trackedRef.current.snapBox = box;

      // Frozen accessor-backed target preserves Object.isFrozen(proxy) === true
      // without triggering non-writable data-property Proxy invariants when box.current advances.
      const accessorTarget = Object.create(Object.getPrototypeOf(snap)) as Record<PropertyKey, unknown>;
      for (const key of Reflect.ownKeys(snap)) {
        const desc = Reflect.getOwnPropertyDescriptor(snap, key);
        Object.defineProperty(accessorTarget, key, {
          enumerable: desc?.enumerable ?? true,
          configurable: false,
          get: () => Reflect.get(box.current, key, box.current)
        });
      }
      Object.freeze(accessorTarget);

      const proxy = new Proxy(accessorTarget as Snap, {
        get(_target, prop) {
          const activeTarget = box.current;
          // Always bind getters to `activeTarget` (never `receiver`) so derived/getter snapshot caches stay exact.
          const val = Reflect.get(activeTarget, prop, activeTarget);
          if (prop === "$state") {
            trackedRef.current.allTracked = true;
          } else if (source.trackedKeys ? source.trackedKeys.has(prop) : (typeof prop === "string" && !prop.startsWith("$") && typeof val !== "function")) {
            trackedRef.current.keys.add(prop);
            trackedRef.current.values.set(prop, val);
          }
          return val;
        }
      }) as unknown as Value;
      return proxy;
    }

    function selectNormal(next: Snap, isServer: boolean): Value {
      const cache = isServer ? serverCache : clientCache;
      const fn = latest.current.selector;

      if (!fn) {
        if (isServer) {
          if (cache.has && cache.selector === undefined && Object.is(cache.input, next)) return cache.output;
          const out = buildTrackedProxy(next, false);
          cache.has = true;
          cache.input = next;
          cache.selector = undefined;
          cache.output = out;
          return out;
        }

        if (cache.has && cache.selector === undefined && Object.is(cache.input, next)) {
          return cache.output;
        }
        const tracked = trackedRef.current;
        if (cache.has && cache.selector === undefined && tracked.committed && !tracked.allTracked) {
          let changed = false;
          for (const key of tracked.keys) {
            const nextVal = Reflect.get(next, key, next);
            if (!Object.is(tracked.values.get(key), nextVal)) {
              changed = true;
              break;
            }
          }
          if (!changed) {
            if (tracked.snapBox) tracked.snapBox.current = next;
            cache.input = next;
            return cache.output;
          }
        }
        const out = buildTrackedProxy(next, true);
        cache.has = true;
        cache.input = next;
        cache.selector = undefined;
        cache.output = out;
        return out;
      }

      if (cache.has && cache.selector === fn && Object.is(cache.input, next)) {
        return cache.output;
      }
      const nextSelection = fn(next);
      cache.selector = fn;
      if (cache.has && latest.current.equal(cache.output, nextSelection)) {
        cache.input = next;
        return cache.output;
      }
      cache.has = true;
      cache.input = next;
      cache.output = nextSelection;
      return nextSelection;
    }

    function readFast(isServer: boolean): Value {
      if (!isServer && upgradedToFull) {
        return selectNormal(source.getSnapshot(), false);
      }

      const cache = isServer ? serverCache : clientCache;
      const fn = latest.current.selector!;
      const readKey = isServer && source.readListKeyServer
        ? (id: ListKey) => source.readListKeyServer!(fastListKey!, id)
        : (id: ListKey) => fastChannel!.readKey(id);
      const readIds = isServer && source.readListIdsServer
        ? () => source.readListIdsServer!(fastListKey!)
        : () => fastChannel!.readIds();

      const rawInput = fastKind === "key" ? readKey(fastId!) : readIds();
      if (cache.has && cache.selector === fn && Object.is(cache.input, rawInput)) {
        return cache.output;
      }

      let active = true;
      const { facade: strictFacade, proxies } = createStrictFastFacade(
        fastKind as "key" | "order",
        fastListKey!,
        fastId,
        readKey,
        readIds,
        () => (isServer ? source.getServerSnapshot() : source.getSnapshot()),
        () => active
      );

      let nextOut: Value;
      try {
        nextOut = fn(strictFacade);
        if (containsAnyRef(nextOut, proxies)) throw FAST_ESCAPE;
      } catch (err) {
        if (err === FAST_ESCAPE) {
          active = false;
          if (isServer) return selectNormal(source.getServerSnapshot(), true);
          upgradeToFullSubscription();
          return selectNormal(source.getSnapshot(), false);
        }
        throw err;
      } finally {
        active = false;
      }

      cache.selector = fn;
      if (cache.has && latest.current.equal(cache.output, nextOut)) {
        cache.input = rawInput;
        return cache.output;
      }
      cache.has = true;
      cache.input = rawInput;
      cache.output = nextOut;
      return nextOut;
    }

    return {
      subscribe: activeSubscribe,
      read: () => (fastKind !== "none" && !upgradedToFull && fastChannel && latest.current.selector)
        ? readFast(false)
        : selectNormal(source.getSnapshot(), false),
      readServer: () => (fastKind !== "none" && fastChannel && latest.current.selector)
        ? readFast(true)
        : selectNormal(source.getServerSnapshot(), true)
    };
  }, [source, fastKind, fastListKey, fastChannel, fastId]);

  return useSyncExternalStore(subscribe, read, readServer);
}

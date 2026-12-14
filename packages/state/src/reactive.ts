// Copy-on-write reactive Proxy engine for @susanbdev/state.
// Inside store mutation functions, writes through live proxies clone strictly
// along the modified path (structural sharing) and freeze immutable snapshots.
// Outside store mutation functions, consumers receive deeply read-only snapshots.

export type PathStep = string | number | symbol | { readonly mapKey: unknown } | { readonly readMapKey: () => unknown };

export type ReactiveHost = {
  readRoot(): Record<string | symbol, unknown>;
  commitRoot(next: Record<string | symbol, unknown>): void;
  batch<T>(update: () => T): T;
};

const RAW_SYMBOL = Symbol("vespoli.state.raw");
const PROXY_SYMBOL = Symbol("vespoli.state.proxy");
export const PRESERVE_READONLY_SYMBOL = Symbol("vespoli.state.preserveReadonly");
const BLOCKED_KEYS = new Set<PropertyKey>(["__proto__", "constructor", "prototype"]);

const ARRAY_MUTATORS = new Set([
  "push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"
]);
const ARRAY_SEARCHERS = new Set(["indexOf", "lastIndexOf", "includes"]);
const TYPED_MUTATORS = new Set([
  "set", "fill", "reverse", "sort", "copyWithin", "swap16", "swap32", "swap64", "write"
]);
const TYPED_CALLBACK_METHODS = new Set([
  "forEach", "map", "filter", "every", "some", "find", "findIndex", "findLast", "findLastIndex"
]);
const TYPED_REDUCE_METHODS = new Set(["reduce", "reduceRight"]);
const SET_ALGEBRA_METHODS = new Set([
  "union", "intersection", "difference", "symmetricDifference",
  "isSubsetOf", "isSupersetOf", "isDisjointFrom"
]);

type TypedArray =
  | Int8Array | Uint8Array | Uint8ClampedArray
  | Int16Array | Uint16Array | Int32Array | Uint32Array
  | Float32Array | Float64Array | BigInt64Array | BigUint64Array;

const READONLY_ERROR = "State is read-only outside store mutation functions";

export function isPlainObject(value: unknown): value is Record<string | symbol, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isTypedArray(value: unknown): value is TypedArray {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

function isNodeBuffer(value: unknown): boolean {
  const bufCtor = (globalThis as { Buffer?: { isBuffer(v: unknown): boolean } }).Buffer;
  return Boolean(bufCtor && bufCtor.isBuffer(value));
}

function isArrayBufferLike(value: unknown): value is ArrayBuffer | SharedArrayBuffer {
  return value instanceof ArrayBuffer
    || (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer);
}

function isMutableBuiltin(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  return (
    value instanceof Map ||
    value instanceof Set ||
    value instanceof Date ||
    isTypedArray(value) ||
    value instanceof DataView ||
    isArrayBufferLike(value)
  );
}

export function isReactiveValue(value: unknown): value is object {
  if (value === null || typeof value !== "object") return false;
  if ((value as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return false;
  return (
    Array.isArray(value) ||
    isPlainObject(value) ||
    value instanceof Map ||
    value instanceof Set ||
    value instanceof Date ||
    isTypedArray(value) ||
    value instanceof DataView ||
    isArrayBufferLike(value)
  );
}

export function isReactiveProxy(value: unknown): boolean {
  return value !== null && (typeof value === "object" || typeof value === "function")
    && Boolean((value as Record<symbol, unknown>)[PROXY_SYMBOL]);
}

export function toRaw<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const unwrapped = (value as Record<symbol, unknown>)[RAW_SYMBOL];
  if (unwrapped !== undefined) return unwrapped as T;
  return value;
}

function copyTypedArray<T extends TypedArray>(node: T): T {
  const bufCtor = (globalThis as { Buffer?: { isBuffer(v: unknown): boolean; from(v: Uint8Array): Uint8Array } }).Buffer;
  if (bufCtor && bufCtor.isBuffer(node)) {
    return bufCtor.from(node as unknown as Uint8Array) as unknown as T;
  }
  return node.slice() as T;
}

type ResizableBufferCtor<B> = new (byteLength: number, options?: { maxByteLength?: number }) => B;

function copyArrayBuffer(node: ArrayBuffer): ArrayBuffer {
  const resizable = (node as ArrayBuffer & { resizable?: boolean; maxByteLength?: number }).resizable;
  const maxByteLength = (node as ArrayBuffer & { maxByteLength?: number }).maxByteLength;
  const Ctor = ArrayBuffer as unknown as ResizableBufferCtor<ArrayBuffer>;
  const copy = resizable && typeof maxByteLength === "number"
    ? new Ctor(node.byteLength, { maxByteLength })
    : new ArrayBuffer(node.byteLength);
  new Uint8Array(copy).set(new Uint8Array(node));
  return copy;
}

function copySharedArrayBuffer(node: SharedArrayBuffer): SharedArrayBuffer {
  const growable = (node as SharedArrayBuffer & { growable?: boolean; maxByteLength?: number }).growable;
  const maxByteLength = (node as SharedArrayBuffer & { maxByteLength?: number }).maxByteLength;
  const Ctor = SharedArrayBuffer as unknown as ResizableBufferCtor<SharedArrayBuffer>;
  const copy = growable && typeof maxByteLength === "number"
    ? new Ctor(node.byteLength, { maxByteLength })
    : new SharedArrayBuffer(node.byteLength);
  new Uint8Array(copy).set(new Uint8Array(node));
  return copy;
}

export function cloneValue<T>(node: T): T {
  if (Array.isArray(node)) return node.slice() as T;
  if (node instanceof Map) return new Map(node) as T;
  if (node instanceof Set) return new Set(node) as T;
  if (node instanceof Date) return new Date(node.getTime()) as T;
  if (isTypedArray(node)) return copyTypedArray(node);
  if (node instanceof DataView) {
    const copyBuf = new ArrayBuffer(node.byteLength);
    new Uint8Array(copyBuf).set(new Uint8Array(node.buffer, node.byteOffset, node.byteLength));
    return new DataView(copyBuf) as T;
  }
  if (node instanceof ArrayBuffer) return copyArrayBuffer(node) as T;
  if (typeof SharedArrayBuffer !== "undefined" && node instanceof SharedArrayBuffer) {
    return copySharedArrayBuffer(node) as T;
  }
  if (isPlainObject(node)) {
    const copy = Object.create(Object.getPrototypeOf(node)) as Record<PropertyKey, unknown>;
    const descs = Object.getOwnPropertyDescriptors(node);
    for (const key of Reflect.ownKeys(descs)) {
      const desc = descs[key as keyof typeof descs] as PropertyDescriptor;
      if ("value" in desc) {
        Object.defineProperty(copy, key, {
          value: desc.value,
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
  return node;
}

function hasProxyDeep(value: unknown, visited: WeakSet<object>): boolean {
  if (value === null || typeof value !== "object") return false;
  if (isReactiveProxy(value)) return true;
  const obj = value as object;
  if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return false;
  if (deeplyFrozen.has(obj) && !containsMutableBuiltin.has(obj)) return false;
  if (visited.has(obj)) return false;
  visited.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      if (hasProxyDeep(obj[i], visited)) return true;
    }
    return false;
  }
  if (obj instanceof Map) {
    for (const [k, v] of obj.entries()) {
      if (hasProxyDeep(k, visited) || hasProxyDeep(v, visited)) return true;
    }
    return false;
  }
  if (obj instanceof Set) {
    for (const v of obj.values()) {
      if (hasProxyDeep(v, visited)) return true;
    }
    return false;
  }
  if (isPlainObject(obj)) {
    for (const key of Reflect.ownKeys(obj)) {
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (desc && "value" in desc && hasProxyDeep(desc.value, visited)) return true;
    }
    return false;
  }
  return false;
}

function unwrapDeepClone<T>(value: T, seen: WeakMap<object, object>): T {
  if (value === null || typeof value !== "object") return value;
  const raw = toRaw(value);
  if (raw !== value) return unwrapDeepClone(raw, seen);
  const obj = raw as object;
  if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return raw;
  const cached = seen.get(obj);
  if (cached !== undefined) return cached as T;

  if (Array.isArray(raw)) {
    const copy = new Array(raw.length);
    seen.set(obj, copy);
    for (let i = 0; i < raw.length; i++) {
      copy[i] = unwrapDeepClone(raw[i], seen);
    }
    return copy as T;
  }

  if (raw instanceof Map) {
    const copy = new Map();
    seen.set(obj, copy);
    for (const [k, v] of raw.entries()) {
      copy.set(unwrapDeepClone(k, seen), unwrapDeepClone(v, seen));
    }
    return copy as T;
  }

  if (raw instanceof Set) {
    const copy = new Set();
    seen.set(obj, copy);
    for (const v of raw.values()) {
      copy.add(unwrapDeepClone(v, seen));
    }
    return copy as T;
  }

  if (isPlainObject(raw)) {
    const copy = Object.create(Object.getPrototypeOf(raw)) as Record<PropertyKey, unknown>;
    seen.set(obj, copy);
    const descs = Object.getOwnPropertyDescriptors(raw);
    for (const key of Reflect.ownKeys(descs)) {
      const desc = descs[key as keyof typeof descs] as PropertyDescriptor;
      if ("value" in desc) {
        Object.defineProperty(copy, key, {
          value: unwrapDeepClone(desc.value, seen),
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

  return raw;
}

export function unwrapDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const raw = toRaw(value);
  const obj = raw as object;
  if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return raw;
  if (deeplyFrozen.has(obj) && !containsMutableBuiltin.has(obj)) return raw;
  if (!hasProxyDeep(raw, new WeakSet<object>())) return raw;
  return unwrapDeepClone(raw, new WeakMap<object, object>());
}

function cloneIncomingWalk<T>(value: T, seen: WeakMap<object, unknown>): T {
  if (value === null || typeof value !== "object") return value;
  const raw = toRaw(value);
  const obj = raw as object;
  if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return raw;
  if (deeplyFrozen.has(obj) && !containsMutableBuiltin.has(obj)) return raw;
  if (seen.has(obj)) return seen.get(obj) as T;

  if (Array.isArray(raw)) {
    const copy = new Array(raw.length);
    seen.set(obj, copy);
    for (let i = 0; i < raw.length; i++) {
      copy[i] = cloneIncomingWalk(raw[i], seen);
    }
    return copy as T;
  }

  if (raw instanceof Map) {
    const copy = new Map();
    seen.set(obj, copy);
    for (const [k, v] of raw.entries()) {
      copy.set(cloneIncomingWalk(k, seen), cloneIncomingWalk(v, seen));
    }
    return copy as T;
  }

  if (raw instanceof Set) {
    const copy = new Set();
    seen.set(obj, copy);
    for (const v of raw.values()) {
      copy.add(cloneIncomingWalk(v, seen));
    }
    return copy as T;
  }

  if (raw instanceof Date || isTypedArray(raw) || raw instanceof DataView || isArrayBufferLike(raw)) {
    const copy = cloneValue(raw);
    seen.set(obj, copy as object);
    return copy;
  }

  if (isPlainObject(raw)) {
    const copy = Object.create(Object.getPrototypeOf(raw)) as Record<PropertyKey, unknown>;
    seen.set(obj, copy);
    const descs = Object.getOwnPropertyDescriptors(raw);
    for (const key of Reflect.ownKeys(descs)) {
      const desc = descs[key as keyof typeof descs] as PropertyDescriptor;
      if ("value" in desc) {
        Object.defineProperty(copy, key, {
          value: cloneIncomingWalk(desc.value, seen),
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

  return raw;
}

export function cloneIncoming<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const raw = toRaw(value);
  const obj = raw as object;
  if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return raw;
  if (deeplyFrozen.has(obj) && !containsMutableBuiltin.has(obj)) return raw;
  return cloneIncomingWalk(raw, new WeakMap<object, unknown>());
}

const deeplyFrozen = new WeakSet<object>();
const containsMutableBuiltin = new WeakSet<object>();

export function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const visited = new Set<object>();
  const toMarkFrozen: object[] = [];
  const parents = new Map<object, object[]>();
  const mutableQueue: object[] = [];

  const linkParent = (child: object, parent: object | undefined): void => {
    if (!parent) return;
    let list = parents.get(child);
    if (!list) {
      list = [];
      parents.set(child, list);
    }
    list.push(parent);
  };

  const walk = (val: unknown, parent: object | undefined): void => {
    if (val === null || typeof val !== "object") return;
    const obj = val as object;
    if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return;

    linkParent(obj, parent);

    if (deeplyFrozen.has(obj)) {
      if (containsMutableBuiltin.has(obj)) mutableQueue.push(obj);
      return;
    }

    if (visited.has(obj)) return;
    visited.add(obj);

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        walk(obj[i], obj);
      }
      if (!Object.isFrozen(obj)) Object.freeze(obj);
      toMarkFrozen.push(obj);
      return;
    }

    if (isPlainObject(obj)) {
      let hasAccessor = false;
      for (const key of Reflect.ownKeys(obj)) {
        const desc = Object.getOwnPropertyDescriptor(obj, key);
        if (!desc) continue;
        if ("value" in desc) {
          walk(desc.value, obj);
        } else if (desc.get) {
          hasAccessor = true;
        }
      }
      if (!Object.isFrozen(obj)) Object.freeze(obj);
      toMarkFrozen.push(obj);
      if (hasAccessor) {
        containsMutableBuiltin.add(obj);
        mutableQueue.push(obj);
      }
      return;
    }

    if (obj instanceof Map) {
      containsMutableBuiltin.add(obj);
      mutableQueue.push(obj);
      for (const [k, v] of obj.entries()) {
        walk(k, obj);
        walk(v, obj);
      }
      return;
    }

    if (obj instanceof Set) {
      containsMutableBuiltin.add(obj);
      mutableQueue.push(obj);
      for (const v of obj.values()) {
        walk(v, obj);
      }
      return;
    }

    if (isMutableBuiltin(obj)) {
      containsMutableBuiltin.add(obj);
      mutableQueue.push(obj);
    }
  };

  walk(value, undefined);

  const seenMutable = new Set<object>(mutableQueue);
  for (let i = 0; i < mutableQueue.length; i++) {
    const cur = mutableQueue[i]!;
    containsMutableBuiltin.add(cur);
    const curParents = parents.get(cur);
    if (!curParents) continue;
    for (let j = 0; j < curParents.length; j++) {
      const p = curParents[j]!;
      if (!seenMutable.has(p)) {
        seenMutable.add(p);
        mutableQueue.push(p);
      }
    }
  }

  for (let i = 0; i < toMarkFrozen.length; i++) {
    deeplyFrozen.add(toMarkFrozen[i]!);
  }

  return value;
}

const readonlyViews = new WeakMap<object, object>();

function failReadonly(): never {
  throw new TypeError(READONLY_ERROR);
}

function isTypedMutatorProp(prop: PropertyKey): boolean {
  return typeof prop === "string" && (
    TYPED_MUTATORS.has(prop)
    || prop.startsWith("write")
    || prop.endsWith("Write")
    || prop.startsWith("set")
    || prop.startsWith("swap")
  );
}

function isFreezeNoopDescriptor(target: object, prop: PropertyKey, desc: PropertyDescriptor): boolean {
  return Object.hasOwn(target, prop)
    && !("value" in desc)
    && !("get" in desc)
    && !("set" in desc)
    && !("enumerable" in desc)
    && desc.configurable === false
    && (!("writable" in desc) || desc.writable === false);
}

export function wrapReadOnly<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const raw = toRaw(value);
  const obj = raw as object;
  if ((obj as Record<symbol, unknown>)[PRESERVE_READONLY_SYMBOL]) return raw;

  // Fast path: deeply frozen plain objects/arrays with zero nested mutable built-ins need zero Proxy overhead.
  if ((Array.isArray(obj) || isPlainObject(obj)) && deeplyFrozen.has(obj) && !containsMutableBuiltin.has(obj)) {
    return raw;
  }
  if (!Array.isArray(obj) && !isPlainObject(obj) && !isMutableBuiltin(obj)) {
    return raw;
  }

  const existing = readonlyViews.get(obj);
  if (existing) return existing as T;

  // Plain object or Array containing a nested mutable built-in, accessor, or unfrozen getter return:
  // Use a frozen accessor-backed shadow target so Object.isFrozen/Object.freeze/Object.keys
  // work cleanly with zero JS Proxy invariant violations.
  if (Array.isArray(obj) || isPlainObject(obj)) {
    const isArr = Array.isArray(obj);
    const shadow: object = isArr ? new Array(obj.length) : Object.create(Object.getPrototypeOf(obj));
    let proxy!: object;
    for (const key of Reflect.ownKeys(obj)) {
      if (isArr && key === "length") continue;
      const desc = Reflect.getOwnPropertyDescriptor(obj, key);
      if (!desc) continue;
      if ("get" in desc || "set" in desc) {
        const origGet = desc.get;
        Object.defineProperty(shadow, key, {
          enumerable: Boolean(desc.enumerable),
          configurable: false,
          get: origGet ? () => wrapReadOnly(origGet.call(proxy)) : undefined,
          set: undefined
        });
      } else {
        const rawVal = desc.value;
        Object.defineProperty(shadow, key, {
          enumerable: Boolean(desc.enumerable),
          configurable: false,
          get: () => {
            if (key === "valueOf" && typeof rawVal === "function") {
              if (rawVal === Object.prototype.valueOf) return () => proxy;
              return () => wrapReadOnly((rawVal as () => unknown).call(proxy));
            }
            if (typeof rawVal === "function") return rawVal;
            return wrapReadOnly(rawVal);
          },
          set: undefined
        });
      }
    }
    Object.freeze(shadow);

    proxy = new Proxy(shadow, {
      get(_t, prop) {
        if (prop === RAW_SYMBOL) return obj;
        if (prop === PROXY_SYMBOL) return true;
        if (prop === "valueOf") {
          const val = Reflect.get(obj, prop, obj);
          if (val === Object.prototype.valueOf) return () => proxy;
          if (typeof val === "function") return () => wrapReadOnly((val as () => unknown).call(proxy));
          return wrapReadOnly(val);
        }
        const desc = Reflect.getOwnPropertyDescriptor(obj, prop);
        if (desc && ("get" in desc || "set" in desc)) {
          return desc.get ? wrapReadOnly(desc.get.call(proxy)) : undefined;
        }
        const val = Reflect.get(obj, prop, obj);
        if (typeof val === "function") return val;
        return wrapReadOnly(val);
      },
      set: () => failReadonly(),
      deleteProperty: () => failReadonly(),
      defineProperty: (t, prop, desc) => {
        if (isFreezeNoopDescriptor(t, prop, desc)) return true;
        return failReadonly();
      },
      setPrototypeOf: () => failReadonly(),
      preventExtensions: () => true,
      has: (_t, prop) => prop === RAW_SYMBOL || prop === PROXY_SYMBOL || Reflect.has(obj, prop)
    });
    if (deeplyFrozen.has(obj)) readonlyViews.set(obj, proxy);
    return proxy as T;
  }

  const proxy: object = new Proxy(obj, {
    get(target, prop) {
      if (prop === RAW_SYMBOL) return target;
      if (prop === PROXY_SYMBOL) return true;

      if (target instanceof Date) {
        if (typeof prop === "string" && prop.startsWith("set") && typeof Reflect.get(target, prop, target) === "function") {
          return failReadonly;
        }
        const member = Reflect.get(target, prop, target);
        return typeof member === "function" ? member.bind(target) : member;
      }

      if (prop === "valueOf" && Reflect.get(target, prop, target) === Object.prototype.valueOf) {
        return () => proxy;
      }

      if (target instanceof Map) {
        if (prop === "set" || prop === "delete" || prop === "clear") return failReadonly;
        if (prop === "size") return target.size;
        if (prop === "get") return (k: unknown) => wrapReadOnly(target.get(toRaw(k)));
        if (prop === "has") return (k: unknown) => target.has(toRaw(k));
        if (prop === "forEach") {
          return (cb: (v: unknown, k: unknown, m: unknown) => void, thisArg?: unknown) => {
            target.forEach((v, k) => cb.call(thisArg, wrapReadOnly(v), wrapReadOnly(k), proxy));
          };
        }
        if (prop === "keys") return function* () { for (const k of target.keys()) yield wrapReadOnly(k); };
        if (prop === "values") return function* () { for (const v of target.values()) yield wrapReadOnly(v); };
        if (prop === "entries" || prop === Symbol.iterator) {
          return function* () { for (const [k, v] of target.entries()) yield [wrapReadOnly(k), wrapReadOnly(v)]; };
        }
        const member = Reflect.get(target, prop, target);
        return typeof member === "function" ? member.bind(target) : member;
      }

      if (target instanceof Set) {
        if (prop === "add" || prop === "delete" || prop === "clear") return failReadonly;
        if (prop === "size") return target.size;
        if (prop === "has") return (v: unknown) => target.has(toRaw(v));
        if (prop === "forEach") {
          return (cb: (v: unknown, v2: unknown, s: unknown) => void, thisArg?: unknown) => {
            target.forEach((v) => {
              const ro = wrapReadOnly(v);
              cb.call(thisArg, ro, ro, proxy);
            });
          };
        }
        if (prop === "values" || prop === "keys" || prop === Symbol.iterator) {
          return function* () { for (const v of target.values()) yield wrapReadOnly(v); };
        }
        if (prop === "entries") {
          return function* () { for (const v of target.values()) { const ro = wrapReadOnly(v); yield [ro, ro]; } };
        }
        if (typeof prop === "string" && SET_ALGEBRA_METHODS.has(prop) && typeof Reflect.get(target, prop, target) === "function") {
          return (other: unknown) => runSetAlgebra(target, prop, other);
        }
        const member = Reflect.get(target, prop, target);
        return typeof member === "function" ? member.bind(target) : member;
      }

      if (isTypedArray(target)) {
        if (isTypedMutatorProp(prop)) return failReadonly;
        if (prop === "buffer" || prop === "parent") return failReadonly();
        if (prop === "subarray" || (prop === "slice" && isNodeBuffer(target))) {
          return (...args: number[]) => copyTypedArray(target.subarray(...args));
        }
        if (typeof prop === "string" && TYPED_CALLBACK_METHODS.has(prop)) {
          return (cb: (val: unknown, idx: number, arr: unknown) => unknown, thisArg?: unknown) => {
            const fn = Reflect.get(target, prop, target) as (c: typeof cb, t?: unknown) => unknown;
            return fn.call(target, (val: unknown, idx: number) => cb.call(thisArg, val, idx, proxy));
          };
        }
        if (typeof prop === "string" && TYPED_REDUCE_METHODS.has(prop)) {
          return (cb: (acc: unknown, val: unknown, idx: number, arr: unknown) => unknown, ...rest: unknown[]) => {
            const fn = Reflect.get(target, prop, target) as (...a: unknown[]) => unknown;
            const wrapped = (acc: unknown, val: unknown, idx: number) => cb(acc, val, idx, proxy);
            return rest.length > 0 ? fn.call(target, wrapped, rest[0]) : fn.call(target, wrapped);
          };
        }
        const member = Reflect.get(target, prop, target);
        return typeof member === "function" ? member.bind(target) : member;
      }

      if (target instanceof DataView) {
        if (prop === "buffer") return failReadonly();
        if (typeof prop === "string" && prop.startsWith("set") && typeof Reflect.get(target, prop, target) === "function") {
          return failReadonly;
        }
        const member = Reflect.get(target, prop, target);
        return typeof member === "function" ? member.bind(target) : member;
      }

      if (isArrayBufferLike(target)) {
        if (prop === "resize" || prop === "grow" || prop === "transfer" || prop === "transferToFixedLength") {
          return failReadonly;
        }
        const member = Reflect.get(target, prop, target);
        return typeof member === "function" ? member.bind(target) : member;
      }

      return Reflect.get(target, prop, target);
    },
    set: () => failReadonly(),
    deleteProperty: () => failReadonly(),
    defineProperty: () => failReadonly(),
    setPrototypeOf: () => failReadonly(),
    preventExtensions: () => failReadonly()
  });

  readonlyViews.set(obj, proxy);
  return proxy as T;
}

function runSetAlgebra(target: Set<unknown>, prop: string, other: unknown): unknown {
  const roSet = new Set<unknown>();
  for (const v of target.values()) roSet.add(wrapReadOnly(v));
  const fn = Reflect.get(roSet, prop, roSet) as (o: unknown) => unknown;
  const rawOther = toRaw(other);
  if (rawOther instanceof Set) {
    const otherIsProxy = other !== rawOther;
    const adapted = new Set<unknown>();
    for (const v of rawOther.values()) {
      const rv = toRaw(v);
      adapted.add(otherIsProxy || target.has(rv) ? wrapReadOnly(rv) : v);
    }
    return fn.call(roSet, adapted);
  }
  return fn.call(roSet, other);
}

function isMapKeyStep(step: PathStep): step is { readonly mapKey: unknown } {
  return typeof step === "object" && step !== null && "mapKey" in step;
}

function isDynamicMapKeyStep(step: PathStep): step is { readonly readMapKey: () => unknown } {
  return typeof step === "object" && step !== null && "readMapKey" in step;
}

function readStep(node: unknown, step: PathStep): unknown {
  if (node === null || typeof node !== "object") return undefined;
  if (isMapKeyStep(step)) {
    return node instanceof Map ? node.get(step.mapKey) : undefined;
  }
  if (isDynamicMapKeyStep(step)) {
    return node instanceof Map ? node.get(step.readMapKey()) : undefined;
  }
  return (node as Record<string | number | symbol, unknown>)[step];
}

function writeStep(clone: object, step: PathStep, value: unknown): void {
  if (isMapKeyStep(step)) {
    if (clone instanceof Map) clone.set(step.mapKey, value);
    return;
  }
  if (isDynamicMapKeyStep(step)) {
    if (clone instanceof Map) clone.set(step.readMapKey(), value);
    return;
  }
  (clone as Record<string | number | symbol, unknown>)[step] = value;
}

export function readAtPath(root: Record<string | symbol, unknown>, path: readonly PathStep[]): unknown {
  let current: unknown = root;
  for (const step of path) {
    current = readStep(current, step);
    if (current === undefined) return undefined;
  }
  return current;
}

export function mutateAtPath(
  host: ReactiveHost,
  path: readonly PathStep[],
  updater: (clone: object, previous: object) => boolean
): boolean {
  if (path.length === 0) return false;
  return host.batch(() => {
    const root = host.readRoot();
    const chain: unknown[] = [root];
    let cursor: unknown = root;
    for (const step of path) {
      cursor = readStep(cursor, step);
      if (cursor === null || typeof cursor !== "object") return false;
      chain.push(cursor);
    }

    const leaf = chain[chain.length - 1] as object;
    const clonedLeaf = cloneValue(leaf);
    if (!updater(clonedLeaf, leaf)) return false;

    let nextChild: unknown = clonedLeaf;
    for (let i = path.length - 1; i >= 0; i--) {
      const parent = chain[i] as object;
      const clonedParent = cloneValue(parent);
      writeStep(clonedParent, path[i]!, nextChild);
      nextChild = clonedParent;
    }

    host.commitRoot(nextChild as Record<string | symbol, unknown>);
    return true;
  });
}

let nextKeyId = 1;
const objectKeyIds = new WeakMap<object, number>();
const symbolKeyIds = new Map<symbol, number>();

function identifyKey(value: unknown): string {
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    let id = objectKeyIds.get(value as object);
    if (!id) {
      id = nextKeyId++;
      objectKeyIds.set(value as object, id);
    }
    return `o:${id}`;
  }
  if (typeof value === "symbol") {
    let id = symbolKeyIds.get(value);
    if (!id) {
      id = nextKeyId++;
      symbolKeyIds.set(value, id);
    }
    return `s:${id}`;
  }
  return `p:${typeof value}:${String(value)}`;
}

function formatPathKey(path: readonly PathStep[]): string {
  let out = "";
  for (let i = 0; i < path.length; i++) {
    const step = path[i]!;
    let token: string;
    if (isMapKeyStep(step)) {
      token = `m:${identifyKey(step.mapKey)}`;
    } else if (isDynamicMapKeyStep(step)) {
      token = `d:${identifyKey(step.readMapKey)}`;
    } else if (typeof step === "symbol") {
      token = identifyKey(step);
    } else {
      token = `k:${String(step)}`;
    }
    out += `${token.length}:${token};`;
  }
  return out;
}

function wrapLiveMapKey(host: ReactiveHost, mapPath: readonly PathStep[], keyObj: unknown): unknown {
  if (!isReactiveValue(keyObj)) return keyObj;
  let activeKey: object = keyObj;
  const keyHost: ReactiveHost = {
    readRoot: () => {
      const liveMap = readAtPath(host.readRoot(), mapPath);
      return { item: liveMap instanceof Map && liveMap.has(activeKey) ? activeKey : undefined };
    },
    commitRoot: (next) => {
      const nextKey = next.item as object | undefined;
      if (nextKey === undefined || nextKey === activeKey) return;
      const prevKey = activeKey;
      const committed = mutateAtPath(host, mapPath, (clone) => {
        const m = clone as Map<unknown, unknown>;
        if (!m.has(prevKey)) return false;
        const entries = Array.from(m.entries());
        m.clear();
        for (const [ek, ev] of entries) {
          m.set(Object.is(ek, prevKey) ? nextKey : ek, ev);
        }
        return true;
      });
      if (committed) activeKey = nextKey;
    },
    batch: (fn) => host.batch(fn)
  };
  return new ReactiveCache().wrapLive(keyHost, ["item"]);
}

function wrapLiveSetElement(host: ReactiveHost, setPath: readonly PathStep[], elemObj: unknown): unknown {
  if (!isReactiveValue(elemObj)) return elemObj;
  let activeEl: object = elemObj;
  const elHost: ReactiveHost = {
    readRoot: () => {
      const liveSet = readAtPath(host.readRoot(), setPath);
      return { item: liveSet instanceof Set && liveSet.has(activeEl) ? activeEl : undefined };
    },
    commitRoot: (next) => {
      const nextEl = next.item as object | undefined;
      if (nextEl === undefined || nextEl === activeEl) return;
      const prevEl = activeEl;
      const committed = mutateAtPath(host, setPath, (clone) => {
        const s = clone as Set<unknown>;
        if (!s.has(prevEl)) return false;
        const items = Array.from(s.values());
        s.clear();
        for (const entry of items) {
          s.add(Object.is(entry, prevEl) ? nextEl : entry);
        }
        return true;
      });
      if (committed) activeEl = nextEl;
    },
    batch: (fn) => host.batch(fn)
  };
  return new ReactiveCache().wrapLive(elHost, ["item"]);
}

export class ReactiveCache {
  private readonly liveObjCache = new Map<string, object>();
  private readonly liveArrCache = new Map<string, object>();

  wrapLive<T>(host: ReactiveHost, path: readonly PathStep[]): T {
    const liveNode = readAtPath(host.readRoot(), path);
    if (!isReactiveValue(liveNode)) return liveNode as T;
    const isArray = Array.isArray(liveNode);
    const cache = isArray ? this.liveArrCache : this.liveObjCache;
    const key = formatPathKey(path);
    const cached = cache.get(key);
    if (cached) return cached as T;
    const created = this.buildLiveProxy(host, path, isArray, liveNode);
    cache.set(key, created);
    return created as T;
  }

  private buildLiveProxy(
    host: ReactiveHost,
    path: readonly PathStep[],
    isArrayTarget: boolean,
    fallbackNode: object
  ): object {
    const target: object = isArrayTarget ? [] : {};

    const readNode = (): object => {
      const cur = readAtPath(host.readRoot(), path);
      return cur !== null && typeof cur === "object" ? cur : fallbackNode;
    };

    const wrapChild = (value: unknown, step: PathStep): unknown => {
      if (!isReactiveValue(value)) return value;
      return this.wrapLive(host, [...path, step]);
    };

    const proxy: object = new Proxy(target, {
      get: (_t, prop, receiver) => {
        if (prop === PROXY_SYMBOL) return true;
        if (prop === RAW_SYMBOL) return readNode();

        const node = readNode();

        if (node instanceof Map) {
          if (prop === "size") return node.size;
          if (prop === "get") {
            return (key: unknown) => {
              const rawKey = toRaw(key);
              const val = node.get(rawKey);
              return wrapChild(val, { mapKey: rawKey });
            };
          }
          if (prop === "has") return (key: unknown) => node.has(toRaw(key));
          if (prop === "set") {
            return (key: unknown, value: unknown) => {
              const rawKey = toRaw(key);
              const rawVal = toRaw(value);
              mutateAtPath(host, path, (clone) => {
                const m = clone as Map<unknown, unknown>;
                if (m.has(rawKey) && Object.is(m.get(rawKey), rawVal)) return false;
                m.set(rawKey, cloneIncoming(value));
                return true;
              });
              return receiver;
            };
          }
          if (prop === "delete") {
            return (key: unknown) => {
              const rawKey = toRaw(key);
              let removed = false;
              mutateAtPath(host, path, (clone) => {
                const m = clone as Map<unknown, unknown>;
                if (!m.has(rawKey)) return false;
                removed = m.delete(rawKey);
                return removed;
              });
              return removed;
            };
          }
          if (prop === "clear") {
            return () => {
              mutateAtPath(host, path, (clone) => {
                const m = clone as Map<unknown, unknown>;
                if (m.size === 0) return false;
                m.clear();
                return true;
              });
            };
          }
          if (prop === "forEach") {
            return (cb: (val: unknown, key: unknown, map: unknown) => void, thisArg?: unknown) => {
              node.forEach((val, key) => {
                const wrappedKey = wrapLiveMapKey(host, path, key);
                const valStep: PathStep = isReactiveValue(key)
                  ? { readMapKey: () => toRaw(wrappedKey) }
                  : { mapKey: key };
                cb.call(thisArg, wrapChild(val, valStep), wrappedKey, receiver);
              });
            };
          }
          if (prop === "keys") {
            return function* () {
              for (const k of node.keys()) yield wrapLiveMapKey(host, path, k);
            };
          }
          if (prop === "values") {
            return function* () {
              for (const [k, v] of node.entries()) yield wrapChild(v, { mapKey: k });
            };
          }
          if (prop === "entries" || prop === Symbol.iterator) {
            return function* () {
              for (const [k, v] of node.entries()) {
                const wrappedKey = wrapLiveMapKey(host, path, k);
                const valStep: PathStep = isReactiveValue(k)
                  ? { readMapKey: () => toRaw(wrappedKey) }
                  : { mapKey: k };
                yield [wrappedKey, wrapChild(v, valStep)];
              }
            };
          }
          const mapMember = Reflect.get(node, prop, node);
          return typeof mapMember === "function" ? mapMember.bind(node) : mapMember;
        }

        if (node instanceof Set) {
          if (prop === "size") return node.size;
          if (prop === "has") return (value: unknown) => node.has(toRaw(value));
          if (prop === "add") {
            return (value: unknown) => {
              const rawVal = toRaw(value);
              mutateAtPath(host, path, (clone) => {
                const s = clone as Set<unknown>;
                if (s.has(rawVal)) return false;
                s.add(cloneIncoming(value));
                return true;
              });
              return receiver;
            };
          }
          if (prop === "delete") {
            return (value: unknown) => {
              const rawVal = toRaw(value);
              let removed = false;
              mutateAtPath(host, path, (clone) => {
                const s = clone as Set<unknown>;
                if (!s.has(rawVal)) return false;
                removed = s.delete(rawVal);
                return removed;
              });
              return removed;
            };
          }
          if (prop === "clear") {
            return () => {
              mutateAtPath(host, path, (clone) => {
                const s = clone as Set<unknown>;
                if (s.size === 0) return false;
                s.clear();
                return true;
              });
            };
          }
          if (prop === "forEach") {
            return (cb: (val: unknown, val2: unknown, set: unknown) => void, thisArg?: unknown) => {
              node.forEach((val) => {
                const wrappedEl = wrapLiveSetElement(host, path, val);
                cb.call(thisArg, wrappedEl, wrappedEl, receiver);
              });
            };
          }
          if (prop === "values" || prop === "keys" || prop === Symbol.iterator) {
            return function* () {
              for (const v of node.values()) yield wrapLiveSetElement(host, path, v);
            };
          }
          if (prop === "entries") {
            return function* () {
              for (const v of node.values()) {
                const wrappedEl = wrapLiveSetElement(host, path, v);
                yield [wrappedEl, wrappedEl];
              }
            };
          }
          if (typeof prop === "string" && SET_ALGEBRA_METHODS.has(prop) && typeof Reflect.get(node, prop, node) === "function") {
            return (other: unknown) => runSetAlgebra(node, prop, other);
          }
          const setMember = Reflect.get(node, prop, node);
          return typeof setMember === "function" ? setMember.bind(node) : setMember;
        }

        if (node instanceof Date) {
          const member = Reflect.get(node, prop, node);
          if (typeof prop === "string" && prop.startsWith("set") && typeof member === "function") {
            return (...args: unknown[]) => {
              let result: unknown = Number.NaN;
              mutateAtPath(host, path, (clone, prev) => {
                const d = clone as Date;
                const fn = Reflect.get(d, prop, d) as (...a: unknown[]) => unknown;
                result = fn.apply(d, args);
                return !Object.is(d.getTime(), (prev as Date).getTime());
              });
              return result;
            };
          }
          return typeof member === "function" ? member.bind(node) : member;
        }

        if (isTypedArray(node)) {
          const viewMember = Reflect.get(node, prop, node);
          if (prop === "buffer" || prop === "parent") {
            return wrapReadOnly(viewMember);
          }
          if (isTypedMutatorProp(prop) && typeof viewMember === "function") {
            return (...args: unknown[]) => {
              const cleanArgs = args.map((arg) => toRaw(arg));
              let result: unknown;
              mutateAtPath(host, path, (clone) => {
                const fn = Reflect.get(clone, prop, clone) as (...a: unknown[]) => unknown;
                result = fn.apply(clone, cleanArgs);
                return true;
              });
              if (prop === "set") return undefined;
              if (prop === "fill" || prop === "reverse" || prop === "sort" || prop === "copyWithin"
                || prop === "swap16" || prop === "swap32" || prop === "swap64") {
                return receiver;
              }
              return result;
            };
          }
          if (prop === "subarray" || (prop === "slice" && isNodeBuffer(node))) {
            return (...args: number[]) => copyTypedArray(node.subarray(...args));
          }
          if (typeof prop === "string" && TYPED_CALLBACK_METHODS.has(prop)) {
            return (cb: (val: unknown, idx: number, arr: unknown) => unknown, thisArg?: unknown) => {
              const fn = Reflect.get(node, prop, node) as (c: typeof cb, t?: unknown) => unknown;
              return fn.call(node, (val: unknown, idx: number) => cb.call(thisArg, val, idx, receiver));
            };
          }
          if (typeof prop === "string" && TYPED_REDUCE_METHODS.has(prop)) {
            return (cb: (acc: unknown, val: unknown, idx: number, arr: unknown) => unknown, ...rest: unknown[]) => {
              const fn = Reflect.get(node, prop, node) as (...a: unknown[]) => unknown;
              const wrapped = (acc: unknown, val: unknown, idx: number) => cb(acc, val, idx, receiver);
              return rest.length > 0 ? fn.call(node, wrapped, rest[0]) : fn.call(node, wrapped);
            };
          }
          return typeof viewMember === "function" ? viewMember.bind(node) : viewMember;
        }

        if (node instanceof DataView) {
          if (prop === "buffer") return wrapReadOnly(node.buffer);
          const dvMember = Reflect.get(node, prop, node);
          if (typeof prop === "string" && prop.startsWith("set") && typeof dvMember === "function") {
            return (...args: unknown[]) => {
              let result: unknown;
              mutateAtPath(host, path, (clone) => {
                const fn = Reflect.get(clone, prop, clone) as (...a: unknown[]) => unknown;
                result = fn.apply(clone, args);
                return true;
              });
              return result;
            };
          }
          return typeof dvMember === "function" ? dvMember.bind(node) : dvMember;
        }

        if (isArrayBufferLike(node)) {
          const abMember = Reflect.get(node, prop, node);
          if ((prop === "resize" || prop === "grow") && typeof abMember === "function") {
            return (...args: unknown[]) => {
              let result: unknown;
              mutateAtPath(host, path, (clone, prev) => {
                const fn = Reflect.get(clone, prop, clone) as (...a: unknown[]) => unknown;
                result = fn.apply(clone, args);
                return (clone as ArrayBufferLike).byteLength !== (prev as ArrayBufferLike).byteLength;
              });
              return result;
            };
          }
          if ((prop === "transfer" || prop === "transferToFixedLength") && typeof abMember === "function") {
            return (...args: unknown[]) => {
              const detachedCopy = cloneValue(node);
              const fn = Reflect.get(detachedCopy, prop, detachedCopy) as (...a: unknown[]) => unknown;
              return fn.apply(detachedCopy, args);
            };
          }
          return typeof abMember === "function" ? abMember.bind(node) : abMember;
        }

        if (Array.isArray(node) && typeof prop === "string") {
          if (ARRAY_MUTATORS.has(prop)) {
            return (...args: unknown[]) => {
              const cleanArgs = args.map((arg) => cloneIncoming(arg));
              let result: unknown;
              const didChange = mutateAtPath(host, path, (clone) => {
                const arr = clone as unknown[];
                if ((prop === "pop" || prop === "shift") && arr.length === 0) return false;
                if ((prop === "push" || prop === "unshift") && cleanArgs.length === 0) {
                  result = arr.length;
                  return false;
                }
                if ((prop === "sort" || prop === "reverse") && arr.length <= 1) return false;
                if ((prop === "fill" || prop === "copyWithin") && arr.length === 0) return false;
                if (prop === "splice") {
                  if (cleanArgs.length === 0) {
                    result = [];
                    return false;
                  }
                  const delCount = cleanArgs.length === 1 ? arr.length : Number(cleanArgs[1]);
                  if ((Number.isNaN(delCount) || delCount <= 0) && cleanArgs.length <= 2) {
                    result = [];
                    return false;
                  }
                }
                const fn = Reflect.get(arr, prop, arr) as (...a: unknown[]) => unknown;
                result = fn.apply(arr, cleanArgs);
                return true;
              });
              if (prop === "sort" || prop === "reverse" || prop === "fill" || prop === "copyWithin") {
                return receiver;
              }
              if (!didChange && (prop === "push" || prop === "unshift")) {
                return (readNode() as unknown[]).length;
              }
              return result;
            };
          }
          if (ARRAY_SEARCHERS.has(prop)) {
            return (searchElement: unknown, fromIndex?: number) => {
              const fn = Reflect.get(node, prop, node) as (el: unknown, idx?: number) => unknown;
              return fromIndex === undefined
                ? fn.call(node, toRaw(searchElement))
                : fn.call(node, toRaw(searchElement), fromIndex);
            };
          }
        }

        const value = Reflect.get(node, prop, node);
        if (typeof value === "function") return value;
        const step: PathStep = Array.isArray(node) && typeof prop === "string" && /^(?:0|[1-9]\d*)$/.test(prop)
          ? Number(prop)
          : prop;
        return wrapChild(value, step);
      },

      set: (_t, prop, value) => {
        if (BLOCKED_KEYS.has(prop)) return false;
        const rawVal = toRaw(value);
        mutateAtPath(host, path, (clone) => {
          const rec = clone as Record<string | symbol, unknown>;
          if (isTypedArray(clone)) {
            const hadOwn = Object.hasOwn(rec, prop);
            if (!hadOwn) return false;
            const prevVal = rec[prop];
            rec[prop] = rawVal;
            return !Object.is(prevVal, rec[prop]);
          }
          if (Object.is(rec[prop], rawVal) && Object.hasOwn(rec, prop)) return false;
          rec[prop] = cloneIncoming(value);
          return true;
        });
        return true;
      },

      deleteProperty: (_t, prop) => {
        if (BLOCKED_KEYS.has(prop)) return false;
        mutateAtPath(host, path, (clone) => {
          const rec = clone as Record<string | symbol, unknown>;
          if (!Object.hasOwn(rec, prop)) return false;
          delete rec[prop];
          return true;
        });
        return true;
      },

      defineProperty: (_t, prop, descriptor) => {
        if (BLOCKED_KEYS.has(prop)) return false;
        if (descriptor.configurable === false) return false;
        const cleanDesc = "value" in descriptor
          ? { ...descriptor, value: cloneIncoming(descriptor.value) }
          : descriptor;
        mutateAtPath(host, path, (clone) => {
          Object.defineProperty(clone, prop, cleanDesc);
          return true;
        });
        return true;
      },

      setPrototypeOf: () => false,

      has: (_t, prop) => {
        if (prop === PROXY_SYMBOL || prop === RAW_SYMBOL) return true;
        return Reflect.has(readNode(), prop);
      },

      ownKeys: (t) => {
        const node = readNode();
        const keys = Reflect.ownKeys(node);
        if (Array.isArray(t)) {
          t.length = Array.isArray(node) ? node.length : 0;
          if (!keys.includes("length")) keys.push("length");
        }
        return keys;
      },

      getOwnPropertyDescriptor: (t, prop) => {
        const node = readNode();
        if (Array.isArray(t) && prop === "length") {
          t.length = Array.isArray(node) ? node.length : 0;
          return Reflect.getOwnPropertyDescriptor(t, "length");
        }
        const desc = Reflect.getOwnPropertyDescriptor(node, prop);
        if (!desc) return undefined;
        return { ...desc, configurable: true };
      },

      getPrototypeOf: () => Reflect.getPrototypeOf(readNode())
    });

    return proxy;
  }
}

export function applyDraftMutation<T extends object>(item: T, updater: (draft: T) => void): T {
  let root: Record<string | symbol, unknown> = { item };
  const host: ReactiveHost = {
    readRoot: () => root,
    commitRoot: (next) => { root = next; },
    batch: (fn) => fn()
  };
  const cache = new ReactiveCache();
  const draft = cache.wrapLive<T>(host, ["item"]);
  updater(draft);
  return root.item as T;
}

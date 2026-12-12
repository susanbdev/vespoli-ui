export type Immutable<T> =
  T extends (...args: never[]) => unknown ? T :
  T extends Date ? Omit<T, `set${string}`> :
  T extends ReadonlyMap<infer K, infer V> ? ReadonlyMap<Immutable<K>, Immutable<V>> :
  T extends ReadonlySet<infer V> ? ReadonlySet<Immutable<V>> :
  T extends object ? { readonly [K in keyof T]: Immutable<T[K]> } : T;

type ViewMutation = `set${string}` | "copyWithin" | "fill" | "reverse" | "sort";
type BufferMutation = "grow" | "resize" | "transfer" | "transferToFixedLength";

export type Immutable<T> =
  T extends (...args: never[]) => unknown ? T :
  T extends Date ? Omit<T, `set${string}`> :
  T extends ReadonlyMap<infer K, infer V> ? ReadonlyMap<Immutable<K>, Immutable<V>> :
  T extends ReadonlySet<infer V> ? ReadonlySet<Immutable<V>> :
  T extends ArrayBufferLike ? Omit<T, BufferMutation> :
  T extends ArrayBufferView ? {
    readonly [K in keyof T as K extends ViewMutation ? never : K]:
      K extends "subarray" ? T[K] extends (...args: infer P) => infer R ? (...args: P) => Immutable<R> : never :
      Immutable<T[K]>;
  } :
  T extends object ? { readonly [K in keyof T]: Immutable<T[K]> } : T;

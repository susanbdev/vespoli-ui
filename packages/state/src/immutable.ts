type ViewMutation = `set${string}` | `write${string}` | `${string}Write` | `swap${string}` | "copyWithin" | "fill" | "reverse" | "sort";
type BufferMutation = "grow" | "resize" | "transfer" | "transferToFixedLength";
type Iteration = "every" | "some" | "filter" | "find" | "findIndex" | "findLast" | "findLastIndex" | "forEach" | "map";

// Buffer.slice borrows storage. TypedArray.slice and the results of map/filter own theirs.
type Borrowed<T> = "subarray" | "valueOf" | ("write" extends keyof T ? "slice" : never);
type ViewIteration<T, F> = F extends (
  visit: (value: infer V, index: number, view: infer _View) => infer C, ...args: infer A
) => infer R ? (visit: (value: V, index: number, view: Immutable<T>) => C, ...args: A) => R : never;

type Reducer<T, V, A> = (result: A, value: V, index: number, view: Immutable<T>) => A;
type ViewReduction<T> = T extends ArrayLike<infer V> ? {
  (reduce: Reducer<T, V, V>): V;
  (reduce: Reducer<T, V, V>, initial: V): V;
  <A>(reduce: Reducer<T, V, A>, initial: A): A;
} : never;

export type Immutable<T> =
  T extends (...args: never[]) => unknown ? T :
  T extends Date ? Omit<T, `set${string}`> :
  T extends ReadonlyMap<infer K, infer V> ? ReadonlyMap<Immutable<K>, Immutable<V>> :
  T extends ReadonlySet<infer V> ? ReadonlySet<Immutable<V>> :
  // Omit the tag so even older lib targets reject new writable views over borrowed storage.
  T extends ArrayBufferLike ? Readonly<Omit<T, BufferMutation | typeof Symbol.toStringTag>> :
  T extends ArrayBufferView ? {
    readonly [K in keyof T as K extends ViewMutation ? never : K]:
      K extends Iteration ? ViewIteration<T, T[K]> :
      K extends "reduce" | "reduceRight" ? ViewReduction<T> :
      K extends Borrowed<T> ? T[K] extends (...args: infer P) => infer R ? (...args: P) => Immutable<R> : never :
      Immutable<T[K]>;
  } :
  T extends object ? { readonly [K in keyof T]: Immutable<T[K]> } : T;

import { createStoreScope, defineStore, type Immutable } from "@susanbdev/state";

const useCounter = defineStore("counter", {
  state: () => ({
    count: 0, label: "", nested: { count: 0 }, values: [1],
    lookup: new Map<string, number>(), bytes: new Uint8Array([1])
  }),
  getters: {
    double: (state) => state.count * 2,
    valuesCopy: (state) => [...state.values],
    description(): string {
      return `${this.label}: ${this.double}`;
    }
  },
  actions: {
    add(amount: number) {
      this.count += amount;
      return this.description;
    },
    rename(name: string) {
      this.$patch({ label: name });
      return this.add(1);
    },
    replace() {
      this.nested = { ...this.nested, count: 1 };
      this.values = [...this.values, 2];
      const bytes = this.bytes.slice();
      bytes.set([2]);
      this.bytes = bytes;
      // @ts-expect-error Actions replace nested values.
      this.nested.count++;
      // @ts-expect-error Published maps expose a readonly interface.
      this.lookup.set("a", 2);
    }
  }
});

function useExample() {
  const scope = createStoreScope((initializing) => useCounter.getStore(initializing).count = 4);
  const doubled: number = useCounter((store) => store.double, { scope });
  const selection = useCounter((store) => ({ value: store.nested.count }), {
    equal: (left, right) => left.value === right.value
  });
  const whole = useCounter(undefined, { scope });
  const add: (amount: number) => string = whole.add;
  const name: string = useCounter.getStore(scope).rename("counter");
  const count: Promise<number> = whole.$patch(async (state) => ++state.count);
  const label: string = whole.$patch((state) => state.label);
  const updated: void = whole.$patch({ count: 2 });
  const stop: () => void = whole.$subscribe((state) => state.count);
  whole.$patch((state) => {
    state.values = [...state.values, 3];
    // @ts-expect-error Patches replace nested arrays.
    state.values.push(4);
  });

  // @ts-expect-error React snapshots are read-only.
  whole.count = 4;
  // @ts-expect-error Derived values in snapshots are read-only.
  whole.valuesCopy.push(4);
  // @ts-expect-error Snapshot state includes nested readonly fields.
  whole.$state.nested.count++;
  // @ts-expect-error Published typed arrays expose a readonly view.
  whole.$state.bytes.set([2]);
  // @ts-expect-error Subarrays share the underlying buffer.
  whole.$state.bytes.subarray(0).fill(2);
  // @ts-expect-error Subscribers must be synchronous.
  whole.$subscribe(async (state) => state.count);
  // @ts-expect-error Scope initializers must be synchronous.
  createStoreScope(async () => {});
  // @ts-expect-error Action arguments are inferred.
  add("4");
  // @ts-expect-error Patches accept declared state fields only.
  whole.$patch({ extra: 1 });
  return { doubled, selection, name, count, label, updated, stop };
}

void useExample;

const samples = defineStore("samples", {
  state: () => ({ values: new Float32Array(2), counts: new BigUint64Array(2), data: new DataView(new ArrayBuffer(8)) })
}).getStore().$state;

samples.values.forEach((value, index, view) => {
  // @ts-expect-error The callback receives the published view.
  view[index] = value;
});
samples.values.map((value, index, view) => {
  // @ts-expect-error Subarrays share storage even inside a callback.
  view.subarray(index).fill(1);
  return value + 1;
}).fill(0);
samples.values.filter((value, index, view) => {
  // @ts-expect-error Borrowed buffers cannot back a new writable view.
  new Uint8Array(view.buffer);
  return value > index;
}).set([0]);
const total: number = samples.values.reduce((sum, value, index, view) => {
  // @ts-expect-error Reductions borrow the same view.
  view.set([value], index);
  return sum + value;
});
const labels: string[] = samples.counts.reduceRight<string[]>((all, value, index, view) => {
  // @ts-expect-error Generic accumulators must not expose a writable view.
  view[index] = 0n;
  return [...all, (value + 1n).toString()];
}, []);
// @ts-expect-error Map must still return a bigint for a bigint array.
samples.counts.map(() => 1);
// @ts-expect-error A borrowed DataView cannot write.
samples.data.setInt8(0, 1);
// @ts-expect-error DataView storage is borrowed.
new DataView(samples.data.buffer);
new DataView(samples.data.buffer.slice(0)).setInt8(0, 1);
samples.values.slice().reverse();

// Exercise Buffer's structural API without requiring Node types in browser projects.
interface Bytes extends Uint8Array<ArrayBuffer> {
  write(value: string): number;
  writeUInt8(value: number): number;
  swap16(): this;
  slice(start?: number, end?: number): Bytes;
  subarray(start?: number, end?: number): Bytes;
  valueOf(): this;
}
declare const bytes: Immutable<Bytes>;
// @ts-expect-error Buffer slices borrow their storage.
bytes.slice(0).write("x");
// @ts-expect-error Buffer-specific mutations are unavailable.
bytes.swap16();
// @ts-expect-error valueOf returns the same view.
bytes.valueOf().writeUInt8(1);
// @ts-expect-error Buffer callbacks cannot write through the original view.
bytes.some((_, i, view) => ++view[i] > 0);
new Uint8Array(bytes).fill(1);
void total;
void labels;

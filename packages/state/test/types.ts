import { createStoreScope, defineStore } from "@vespoli/state";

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

import { createStoreScope, defineStore } from "@vespoli/state";

const useCounter = defineStore("counter", {
  state: () => ({ count: 0, label: "" }),
  getters: {
    double: (state) => state.count * 2,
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
    }
  }
});

function useExample() {
  const scope = createStoreScope();
  const doubled: number = useCounter((store) => store.double, { scope });
  const whole = useCounter(undefined, { scope });
  const add: (amount: number) => string = whole.add;
  const name: string = useCounter.getStore(scope).rename("counter");
  const count: Promise<number> = whole.$patch(async (state) => ++state.count);
  const label: string = whole.$patch((state) => state.label);
  const updated: void = whole.$patch({ count: 2 });

  // @ts-expect-error React snapshots are read-only.
  whole.count = 4;
  // @ts-expect-error Action arguments are inferred.
  add("4");
  // @ts-expect-error Patches accept declared state fields only.
  whole.$patch({ extra: 1 });
  return { doubled, name, count, label, updated };
}

void useExample;

import { createStoreScope, defineStore, derived, list, state, toRaw, type Immutable } from "@susanbdev/state";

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
    mutateDirectly() {
      this.nested.count++;
      this.values.push(2);
      this.lookup.set("a", 2);
      this.bytes.set([2]);
      const rawBytes = toRaw(this.bytes);
      void rawBytes;
    }
  }
});

type Member = { id: string; name: string; zip: string; meta?: { role: string } };

// Setup store supporting individual state(), spreadable grouped state({ ... }), and auto-sorted list()
const useMembers = defineStore("members", () => {
  const ui = state({ loading: false, filter: "" });
  const members = list<Member>([], { sort: (a, b) => a.name.localeCompare(b.name) });
  const memberCount = derived(() => members.value.length);

  async function fetchMembers() {
    ui.value.loading = true;
    members.set([{ id: "m1", name: "Ada", zip: "10001" }]);
    ui.value.loading = false;
  }

  function saveMember(member: Member) {
    members.upsert(member);
  }

  function updateMember(id: string, fields: Partial<Member>) {
    members.update(id, (draft) => {
      if (fields.name !== undefined) draft.name = fields.name;
      if (fields.zip !== undefined) draft.zip = fields.zip;
    });
  }

  function setFilter(next: string) {
    ui.value.filter = next;
  }

  return { ...ui, members, memberCount, fetchMembers, saveMember, updateMember, setFilter };
});

// Grouped state kept namespaced instead of spread
const useNamespaced = defineStore(() => {
  const data = state({ count: 0, tag: "v1" });
  function bump() {
    data.value.count += 1;
  }
  return { data, bump };
});

async function useExample() {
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
    state.values.push(4);
    state.nested.count += 1;
  });

  // Setup store: strictly read-only external snapshots + spread grouped state + O(1) keyed list
  const { members, loading, filter, memberCount, saveMember, updateMember, setFilter } = useMembers();
  const singleMember = useMembers((s) => s.members.byId("m1"));
  const memberIds: readonly string[] = useMembers((s) => s.members.ids);
  const namespaced = useNamespaced();
  const nsCount: number = namespaced.data.count;
  const isLoading: boolean = loading;
  const currentFilter: string = filter;
  const totalMembers: number = memberCount;
  const first: Immutable<Member> | undefined = members[0];
  saveMember({ id: "m2", name: "Lin", zip: "94107" });
  updateMember("m1", { zip: "20001" });
  setFilter("active");

  // @ts-expect-error Setup store state is strictly read-only outside mutation functions.
  useMembers.getStore().loading = true;
  // @ts-expect-error Setup store list items are strictly read-only outside mutation functions.
  if (first) first.name = "hack";
  // @ts-expect-error Setup store list views are strictly read-only outside mutation functions.
  members.push({ id: "m3", name: "X", zip: "00000" });
  // @ts-expect-error Derived values on setup stores are read-only.
  useMembers.getStore().memberCount = 5;
  // @ts-expect-error Namespaced grouped state is strictly read-only outside mutation functions.
  namespaced.data.count = 2;

  // @ts-expect-error Options store React snapshots are read-only.
  whole.count = 4;
  // @ts-expect-error Options store nested snapshot fields are read-only.
  whole.nested.count++;
  // @ts-expect-error Derived values in snapshots are read-only.
  whole.valuesCopy.push(4);
  // @ts-expect-error Snapshot $state includes nested readonly fields.
  whole.$state.nested.count++;
  // @ts-expect-error Published typed arrays in $state expose a readonly view.
  whole.$state.bytes.set([2]);
  // @ts-expect-error Subarrays in $state share the underlying buffer.
  whole.$state.bytes.subarray(0).fill(2);
  // @ts-expect-error Subscribers must be synchronous.
  whole.$subscribe(async (state) => state.count);
  // @ts-expect-error Scope initializers must be synchronous.
  createStoreScope(async () => {});
  // @ts-expect-error Action arguments are inferred.
  add("4");
  // @ts-expect-error Patches accept declared state fields only.
  whole.$patch({ extra: 1 });
  return { doubled, selection, name, count, label, updated, stop, totalMembers, singleMember, memberIds, nsCount, isLoading, currentFilter };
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
  utf8Write(value: string): number;
  swap16(): this;
  slice(start?: number, end?: number): Bytes;
  subarray(start?: number, end?: number): Bytes;
  valueOf(): this;
}
declare const immutableBytes: Immutable<Bytes>;
// @ts-expect-error Buffer-like methods mutate storage.
immutableBytes.write("a");
// @ts-expect-error Typed byte writers mutate storage.
immutableBytes.writeUInt8(1);
// @ts-expect-error Encoding-prefixed Buffer writers mutate storage.
immutableBytes.utf8Write("a");
// @ts-expect-error Byte swaps mutate storage.
immutableBytes.swap16();
// @ts-expect-error Buffer.slice returns a shared view.
immutableBytes.slice(0).fill(1);
// @ts-expect-error Subarray returns a shared view.
immutableBytes.subarray(0).fill(1);
// @ts-expect-error ValueOf returns the same borrowed view.
immutableBytes.valueOf().fill(1);

// Interface-typed grouped state() spreads cleanly and preserves explicit user `value` constants.
interface FormState {
  count: number;
  name: string;
}
const useInterfaceStore = defineStore("interface-form", () => {
  const form = state<FormState>({ count: 1, name: "ada" });
  const inc = () => {
    form.count.value += 1;
  };
  return { ...form, value: 42 as const, inc };
});
const ifaceStore = useInterfaceStore.getStore();
const ifaceCount: number = ifaceStore.count;
const ifaceName: string = ifaceStore.name;
const ifaceValue: 42 = ifaceStore.value;
const useMultiSpread = defineStore("multi-spread", () => {
  const a = state({ x: 1 });
  const b = state({ y: "hi" });
  return { ...a, ...b, config: { nested: { retries: 3 } } };
});
const multiSpread = useMultiSpread.getStore();
const msX: number = multiSpread.x;
const msY: string = multiSpread.y;
const msRetries: number = multiSpread.config.nested.retries;
// @ts-expect-error Multi-spread grouped state() must not leak phantom .value property.
void multiSpread.value;
// @ts-expect-error Exported setup-store object constants are deeply read-only.
multiSpread.config.nested.retries = 5;
// @ts-expect-error Options-store getStore() nested values are read-only outside actions/$patch.
useCounter.getStore().nested.count++;
// @ts-expect-error Options-store getStore() nested Maps are read-only outside actions/$patch.
useCounter.getStore().lookup.set("x", 1);
void msX;
void msY;
void msRetries;
void ifaceCount;
void ifaceName;
void ifaceValue;
void total;
void labels;

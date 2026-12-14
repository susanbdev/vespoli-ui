import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStoreScope, defineStore, derived, list, state, toRaw } from "@susanbdev/state";

type Member = {
  id: string;
  name: string;
  zip: string;
  meta?: { role: string };
};

test("setup store enforces strict mutations inside store functions with copy-on-write immutability", () => {
  let derivedRuns = 0;
  const useMembers = defineStore("members-deep", () => {
    const memberList = state<Member[]>([
      { id: "m1", name: "Ada", zip: "10001", meta: { role: "admin" } },
      { id: "m2", name: "Lin", zip: "94107", meta: { role: "ops" } }
    ]);
    const memberListCt = derived(() => {
      derivedRuns++;
      return memberList.value.length;
    });
    const firstMember = derived(() => memberList.value[0]);

    function updateMember(index: number, fields: Partial<Member> & { role?: string }) {
      const target = memberList.value[index];
      if (!target) return;
      if (fields.name !== undefined) target.name = fields.name;
      if (fields.zip !== undefined) target.zip = fields.zip;
      if (fields.role !== undefined && target.meta) target.meta.role = fields.role;
    }

    function renameById(id: string, name: string) {
      const found = memberList.value.find((m) => m.id === id);
      if (found) {
        assert.equal(memberList.value.includes(found), true);
        assert.equal(memberList.value.indexOf(found), 0);
        found.name = name;
      }
    }

    function addMember(member: Member) {
      memberList.value.push(member);
    }

    function removeAt(index: number) {
      return memberList.value.splice(index, 1);
    }

    return { memberList, memberListCt, firstMember, updateMember, renameById, addMember, removeAt };
  });

  const store = useMembers.getStore();
  assert.equal(store.memberListCt, 2);
  assert.equal(store.memberListCt, 2);
  assert.equal(derivedRuns, 1, "derived getter caches across repeated reads");
  assert.equal(Object.is(store.firstMember, store.$state.memberList[0]), true, "derived reads raw frozen snapshot");

  // External writes MUST fail in strict mode
  assert.throws(() => {
    (store as unknown as Record<string, unknown>).memberList = [];
  }, TypeError);
  assert.throws(() => {
    (store.memberList[0] as unknown as Member).name = "hack";
  }, TypeError);
  assert.throws(() => {
    (store.memberList as unknown as Member[]).push({ id: "x", name: "X", zip: "0" });
  }, TypeError);

  const snap0 = store.$state;
  const member0Before = snap0.memberList[0];
  const member1Before = snap0.memberList[1];

  // Batched direct nested mutations inside store mutation function
  const notifications: number[] = [];
  store.$subscribe((s) => notifications.push(s.memberList.length));
  store.updateMember(1, { name: "Linus", zip: "98101", role: "lead" });
  assert.equal(notifications.length, 1, "multiple direct mutations in one action emit one commit");

  const snap1 = store.$state;
  assert.notEqual(snap1, snap0);
  assert.notEqual(snap1.memberList, snap0.memberList);
  assert.equal(snap1.memberList[0], member0Before, "untouched sibling keeps identical reference");
  assert.notEqual(snap1.memberList[1], member1Before, "mutated element is cloned copy-on-write");
  assert.deepEqual(snap0.memberList[1], { id: "m2", name: "Lin", zip: "94107", meta: { role: "ops" } });
  assert.deepEqual(snap1.memberList[1], { id: "m2", name: "Linus", zip: "98101", meta: { role: "lead" } });

  store.renameById("m1", "Ada Lovelace");
  assert.equal(store.$state.memberList[0]!.name, "Ada Lovelace");
  assert.equal(snap1.memberList[0]!.name, "Ada", "prior snapshot remains untouched");

  store.addMember({ id: "m3", name: "Grace", zip: "02138" });
  assert.equal(store.memberListCt, 3);
  assert.equal(store.memberList.length, 3);

  const removed = store.removeAt(1);
  assert.equal(removed.length, 1);
  assert.equal(removed[0]!.id, "m2");
  assert.equal(store.memberListCt, 2);

  store.$reset();
  assert.equal(store.memberListCt, 2);
  assert.equal(store.$state.memberList[0]!.name, "Ada");
  assert.equal(store.$state.memberList[1]!.name, "Lin");
});

test("supports grouped state({ ... }) both kept namespaced AND spread flat on return", () => {
  // Style A: spread flat on return
  const useSpread = defineStore(() => {
    const ui = state({ loading: false, filter: "", count: 0, nested: { tag: "v1" } });

    function setFilter(next: string) {
      ui.value.filter = next;
    }
    function bumpCount() {
      ui.value.count += 1;
      ui.value.count += 1; // compound read-after-write sees live value
    }
    function tagNested(tag: string) {
      ui.value.nested.tag = tag;
    }
    function replaceAll() {
      ui.value = { loading: true, filter: "all", count: 10, nested: { tag: "v2" } };
    }

    return { ...ui, setFilter, bumpCount, tagNested, replaceAll };
  });

  const spread = useSpread.getStore();
  assert.equal("value" in spread, false, "spread state must not leak .value metadata key");
  assert.equal(spread.filter, "");
  assert.equal(spread.count, 0);

  spread.setFilter("active");
  assert.equal(spread.filter, "active");
  assert.equal(spread.count, 0);

  spread.bumpCount();
  assert.equal(spread.count, 2, "compound += writes inside store function must never drop updates");

  spread.tagNested("v9");
  assert.equal(spread.nested.tag, "v9");
  assert.throws(() => {
    (spread.nested as unknown as { tag: string }).tag = "illegal";
  }, TypeError);

  spread.replaceAll();
  assert.equal(spread.loading, true);
  assert.equal(spread.filter, "all");
  assert.equal(spread.count, 10);
  assert.equal(spread.nested.tag, "v2");

  // Style B: kept namespaced
  const useNamespaced = defineStore("ns-store", () => {
    const data = state({ loading: false, filter: "init" });
    function update(filter: string) {
      data.value.filter = filter;
      data.value.loading = true;
    }
    return { data, update };
  });

  const ns = useNamespaced.getStore();
  assert.equal(ns.data.filter, "init");
  ns.update("done");
  assert.equal(ns.data.filter, "done");
  assert.equal(ns.data.loading, true);
  assert.throws(() => {
    (ns.data as unknown as { filter: string }).filter = "illegal";
  }, TypeError);
});

test("keyed auto-sorted list() supports O(1) in-place upsert, binary-search sorted insert/move, and immutable snapshots", () => {
  const useDirectory = defineStore("directory", () => {
    const members = list<Member>(
      [
        { id: "m2", name: "Chloe", zip: "94107", meta: { role: "ops" } },
        { id: "m1", name: "Ada", zip: "10001", meta: { role: "admin" } }
      ],
      { sort: (a, b) => a.name.localeCompare(b.name) }
    );
    const count = derived(() => members.value.length);

    function saveFromApi(saved: Member) {
      members.upsert(saved);
    }
    function patchMember(id: string, patch: Partial<Member>) {
      return members.update(id, patch);
    }
    function mutateRole(id: string, role: string) {
      return members.update(id, (draft) => {
        if (draft.meta) draft.meta.role = role;
      });
    }
    function directMutateById(id: string, zip: string) {
      const target = members.byId(id);
      if (target) {
        target.zip = zip;
      }
    }
    function removeMember(id: string) {
      return members.remove(id);
    }
    function replaceAll(items: Member[]) {
      members.set(items);
    }
    function clearAll() {
      members.clear();
    }

    return { members, count, saveFromApi, patchMember, mutateRole, directMutateById, removeMember, replaceAll, clearAll };
  });

  const dir = useDirectory.getStore();
  assert.equal(Array.isArray(dir.members), true, "ListView is a genuine Array");
  assert.deepEqual(dir.members.ids, ["m1", "m2"], "initial items are sorted automatically");
  assert.equal(dir.count, 2);
  assert.equal(dir.members.byId("m1")?.name, "Ada");

  const snap0 = dir.$state;
  const ids0 = dir.members.ids;

  // In-place upsert (same sort key): O(1), preserves ids array reference AND untouched sibling reference
  const m1Before = dir.members.byId("m1");
  dir.saveFromApi({ id: "m2", name: "Chloe", zip: "98101", meta: { role: "ops" } });
  assert.equal(dir.members.ids, ids0, "in-place update keeps exact ids reference");
  assert.equal(dir.members.byId("m1"), m1Before, "untouched sibling keeps identical reference");
  assert.equal(dir.members.byId("m2")?.zip, "98101");
  assert.equal(snap0.members.byId("m2")?.zip, "94107", "historical snapshot stays immutable");

  // Binary-search insert of new item into exact sorted spot
  dir.saveFromApi({ id: "m3", name: "Ben", zip: "02138", meta: { role: "dev" } });
  assert.deepEqual(dir.members.ids, ["m1", "m3", "m2"], "Ben inserted right between Ada and Chloe");
  assert.equal(dir.count, 3);
  assert.equal(snap0.members.length, 2);

  // Updating sort key moves item cleanly to exact new sorted index
  dir.patchMember("m2", { name: "Aaron" });
  assert.deepEqual(dir.members.ids, ["m2", "m1", "m3"], "Chloe renamed to Aaron moves to index 0");

  // Deep nested updater callback & direct byId proxy mutation inside store functions
  dir.mutateRole("m1", "staff");
  assert.equal(dir.members.byId("m1")?.meta?.role, "staff");
  dir.directMutateById("m3", "60601");
  assert.equal(dir.members.byId("m3")?.zip, "60601");

  // Strict read-only outside store
  assert.throws(() => {
    (dir.members.byId("m1") as unknown as Member).name = "illegal";
  }, TypeError);

  // Remove, replaceAll, clear, $reset
  assert.equal(dir.removeMember("m3"), true);
  assert.deepEqual(dir.members.ids, ["m2", "m1"]);
  const snapBeforeClear = dir.$state;
  dir.clearAll();
  assert.equal(dir.members.length, 0);
  assert.equal(snapBeforeClear.members.length, 2);

  dir.replaceAll([{ id: "m9", name: "Zoe", zip: "10001" }]);
  assert.deepEqual(dir.members.ids, ["m9"]);

  dir.$reset();
  assert.deepEqual(dir.members.ids, ["m1", "m2"]);
  assert.equal(dir.members.byId("m2")?.name, "Chloe");
});

test("10,000-item sorted list() updates a single item in O(1) without rewriting order", () => {
  type Row = { id: number; label: string; score: number };
  const seed: Row[] = [];
  for (let i = 0; i < 10_000; i++) {
    seed.push({ id: i, label: `row-${String(i).padStart(5, "0")}`, score: i });
  }

  const useBig = defineStore("big-list", () => {
    const rows = list<Row>(seed, { sort: (a, b) => a.label.localeCompare(b.label) });
    function bumpScore(id: number, score: number) {
      rows.update(id, { score });
    }
    return { rows, bumpScore };
  });

  const store = useBig.getStore();
  const idsBefore = store.rows.ids;
  const start = performance.now();
  store.bumpScore(5432, 999_999);
  const elapsed = performance.now() - start;

  assert.equal(store.rows.ids, idsBefore, "in-place update keeps exact 10k ids array");
  assert.equal(store.rows.byId(5432)?.score, 999_999);
  assert.ok(elapsed < 25, `expected O(1) in-place update on 10k list, took ${elapsed.toFixed(2)}ms`);
});

test("hardens Buffer, Set.forEach, Symbol keys, subarray, Map/Set unwrapDeep, frozen objects, undefined snapshots, and prototype guards", () => {
  const SYM = Symbol("secret");
  const k1 = { id: 1 };
  const k2 = Object.create(null) as { id: number };
  k2.id = 2;

  const useHardened = defineStore("hardened", () => {
    const selected = state<{ name: string } | undefined>(undefined);
    const label = derived(() => selected.value?.name ?? "none");
    const byId = state(new Map<string, { score: number }>([["a", { score: 1 }]]));
    const byObj = state(new Map<object, { label: string }>([[k1, { label: "one" }], [k2, { label: "two" }]]));
    const tags = state(new Set<string>(["v1"]));
    const updated = state(new Date("2026-01-01T00:00:00.000Z"));
    const bytes = state(new Uint8Array([1, 2, 3]));
    const buf = state(Buffer.from([10, 20, 30]));
    const symBox = state<Record<symbol, { count: number }>>({ [SYM]: { count: 1 } });
    const cfg = state<Record<string, unknown>>(Object.freeze({ nested: Object.freeze({ x: 1 }), a: 1 }));
    const morph = state<unknown>([1, 2]);

    function runMutations() {
      selected.value = { name: "Ada" };
      byId.value.get("a")!.score = 42;
      byId.value.set("b", { score: 7 });
      const [mk1, mk2] = Array.from(byObj.value.keys());
      byObj.value.get(mk1!)!.label = "ONE";
      byObj.value.get(mk2!)!.label = "TWO";
      tags.value.add("v2");
      tags.value.forEach((v, _v2, s) => { if (v === "v1") s.delete(v); });
      updated.value.setUTCFullYear(2027);
      bytes.value[0] = 9;
      bytes.value.set([8, 7], 1);
      bytes.value.subarray(0).fill(0); // independent copy: must not mutate snapshot!
      buf.value[0] = 99;
      symBox.value[SYM]!.count = 77;
      cfg.value.a = 2;
      (cfg.value.nested as { x: number }).x = 9;
      // Store a Map containing a proxy -> must unwrapDeep cleanly
      const itemProxy = byId.value.get("a")!;
      byId.value = new Map([["a", itemProxy]]);
    }

    function checkNoOps() {
      const listRef = morph.value as number[];
      listRef.splice(0, 0);
      bytes.value[99] = 5; // out-of-bounds
      bytes.value[0] = 9;  // already 9
    }

    function morphToObject() {
      const held = morph.value;
      morph.value = { ok: true };
      return Object.keys(held as object);
    }

    function attemptProtoAttack() {
      (cfg.value as Record<string, unknown>).__proto__ = { polluted: true };
    }

    function checkDateMethod() {
      return typeof (updated.value as unknown as Record<string, unknown>).setNonExistent;
    }

    return {
      selected, label, byId, byObj, tags, updated, bytes, buf, symBox, cfg, morph,
      runMutations, checkNoOps, morphToObject, attemptProtoAttack, checkDateMethod
    };
  });

  const store = useHardened.getStore();
  const snap0 = store.$state;
  assert.equal(snap0.selected, undefined);
  assert.equal(store.label, "none");
  assert.equal(store.checkDateMethod(), "undefined", "non-existent Date set* method must remain undefined");

  store.runMutations();

  // Finding #1: snap0.selected stays undefined after write
  assert.equal(snap0.selected, undefined);
  assert.equal(store.selected?.name, "Ada");
  assert.equal(store.label, "Ada");

  // Finding #5a: Node Buffer did not mutate snap0.buf in place
  assert.deepEqual(Array.from(snap0.buf), [10, 20, 30]);
  assert.deepEqual(Array.from(store.buf), [99, 20, 30]);

  // Finding #5b: Set.forEach 3rd arg went through CoW proxy, snap0.tags untouched
  assert.equal(snap0.tags.has("v1"), true);
  assert.equal(store.tags.has("v1"), false);
  assert.equal(store.tags.has("v2"), true);

  // Finding #5c: Symbol-keyed nested object mutated CoW cleanly
  assert.equal(snap0.symBox[SYM]!.count, 1);
  assert.equal(store.symBox[SYM]!.count, 77);

  // Finding #5d: subarray().fill(0) did not mutate snapshot bytes
  assert.deepEqual(Array.from(snap0.bytes), [1, 2, 3]);
  assert.deepEqual(Array.from(store.bytes), [9, 8, 7]);

  // Finding #5e: Map containing proxy unwrapped cleanly into raw snapshot
  const storedRaw = toRaw(store.$state.byId).get("a");
  assert.equal(toRaw(storedRaw), storedRaw);
  assert.equal(storedRaw?.score, 42);

  // Finding #6a: frozen objects mutated copy-on-write without Proxy invariant errors
  assert.equal((snap0.cfg as { a: number }).a, 1);
  assert.equal((store.cfg as { a: number }).a, 2);
  assert.equal((store.cfg as { nested: { x: number } }).nested.x, 9);

  // Finding #13c: no-op splice(0,0) & out-of-bounds TypedArray write emit 0 notifications
  let calls = 0;
  const stopNoOp = store.$subscribe(() => { calls++; });
  store.checkNoOps();
  stopNoOp();
  assert.equal(calls, 0);

  // Finding #6c: live array->object transition does not throw on Object.keys(held)
  const keys = store.morphToObject();
  assert.ok(keys.includes("ok"));

  // External Map/Set/Date/TypedArray views throw TypeError on mutation
  assert.throws(() => (store.byId as unknown as Map<string, unknown>).set("x", {}), TypeError);
  assert.throws(() => (store.tags as unknown as Set<string>).add("hack"), TypeError);
  assert.throws(() => (store.updated as unknown as Date).setUTCFullYear(2030), TypeError);
  assert.throws(() => { (store.bytes as unknown as Uint8Array)[0] = 1; }, TypeError);

  // Prototype pollution guard inside action
  assert.throws(() => store.attemptProtoAttack(), TypeError);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  // Finding #11: non-plain setup return and invalid keys rejected
  const useBadArray = defineStore("bad-arr", () => [1, 2] as unknown as Record<string, unknown>);
  assert.throws(() => useBadArray.getStore(), /plain object/);
  const useBadProto = defineStore("bad-proto", () => ({ toString: state(1) }));
  assert.throws(() => useBadProto.getStore(), /Invalid or duplicate store key/);
  const useAliased = defineStore("aliased-ref", () => {
    const shared = state(1);
    return { a: shared, b: shared };
  });
  assert.throws(() => useAliased.getStore(), /multiple keys/);
});

test("options-style defineStore also supports direct nested mutations and scoped SSR", () => {
  const useCart = defineStore("cart-direct", {
    state: () => ({
      line: { quantity: 1 },
      items: [{ sku: "tea", qty: 1 }]
    }),
    getters: {
      totalQty: (s) => s.items.reduce((acc, item) => acc + item.qty, 0)
    },
    actions: {
      bumpFirst() {
        this.line.quantity++;
        this.items[0]!.qty += 2;
      }
    }
  });

  const scopeA = createStoreScope();
  const scopeB = createStoreScope();
  const cartA = useCart.getStore(scopeA);
  const before = cartA.$state;
  const notifications: number[] = [];
  cartA.$subscribe((s) => notifications.push(s.line.quantity));

  cartA.bumpFirst();
  assert.deepEqual(notifications, [2], "batched action emits a single notification");
  assert.equal(before.line.quantity, 1);
  assert.equal(before.items[0]!.qty, 1);
  assert.equal(cartA.$state.line.quantity, 2);
  assert.equal(cartA.$state.items[0]!.qty, 3);
  assert.equal(cartA.totalQty, 3);

  function View({ scope }: { scope: typeof scopeA }) {
    const { totalQty } = useCart(undefined, { scope });
    return createElement("output", null, totalQty);
  }
  assert.equal(renderToString(createElement(View, { scope: scopeA })), "<output>3</output>");
  assert.equal(renderToString(createElement(View, { scope: scopeB })), "<output>1</output>");
});

test("Round 2 regressions: multi-step list delta chain, nested read-only escapes, derived() isolation, grouped state edge cases, and empty lookup keys", () => {
  // Finding #1: multi-step reverse-delta chain + $subscribe lazy snapshots
  const useChain = defineStore("delta-chain", () => {
    const items = list<{ id: string; v: number; tags?: Set<string> }>([{ id: "x", v: 0, tags: new Set(["t0"]) }]);
    const selected = derived(() => items.byId("x"));
    const count = derived(() => items.length);
    function upsert(item: { id: string; v: number; tags?: Set<string> }) { items.upsert(item); }
    function remove(id: string) { return items.remove(id); }
    function lookupEmpty() {
      return {
        byId: items.byId(""),
        has: items.has(""),
        remove: items.remove(""),
        update: items.update("", { v: 1 })
      };
    }
    return { items, selected, count, upsert, remove, lookupEmpty };
  });

  const chain = useChain.getStore();
  const view0 = chain.items;
  const snaps: Array<typeof chain.$state> = [];
  chain.$subscribe((s) => snaps.push(s));

  chain.upsert({ id: "a", v: 1 });
  chain.upsert({ id: "x", v: 99 });
  chain.upsert({ id: "b", v: 2 });
  assert.equal(view0.byId("x")?.v, 0, "view0 stays isolated after 3+ mutations");
  assert.equal(view0.has("b"), false, "view0 must not see future inserts");

  chain.upsert({ id: "c", v: 10 });
  chain.remove("c");
  const snapWithC = snaps[3]!;
  assert.equal(snapWithC.items.byId("c")?.v, 10);
  assert.equal(Array.from(snapWithC.items).some((item) => item === undefined), false);

  // Finding #6: non-throwing empty string lookups inside actions
  assert.deepEqual(chain.lookupEmpty(), { byId: undefined, has: false, remove: false, update: false });

  // Finding #2c: derived(() => items.byId(...)) is read-only (never a live writable proxy)
  assert.throws(() => {
    (chain.selected as unknown as { v: number }).v = 777;
  }, TypeError);

  // Finding #2a, #2b, #2c, #2d: nested collections, valueOf, Buffer, TypedArray callbacks, Map keys, DataView, shallow-frozen, private state
  const useFortress = defineStore("fortress", () => {
    const priv = state({ inner: { secret: 1 } });
    const profile = state({
      tags: new Set(["a"]),
      meta: new Map<Date, { n: number }>([[new Date("2026-01-01T00:00:00Z"), { n: 1 }]]),
      when: new Date("2026-01-01T00:00:00Z"),
      bytes: new Uint8Array([1, 2, 3]),
      buf: Buffer.from([10, 20, 30]),
      dv: new DataView(new ArrayBuffer(4))
    });
    const shallowFrozen = state<Record<string, unknown>>(Object.freeze({ nested: { secret: 1 } }));
    const items = list<{ id: string; tags: Set<string>; nested: { secret: number } }>([
      Object.freeze({ id: "1", tags: new Set(["x"]), nested: { secret: 1 } })
    ]);
    const derivedArr = derived(() => [1, 2]);
    const derivedMap = derived(() => new Map([["k", 1]]));
    const exposePriv = derived(() => priv.value.inner);

    function mutatePrivAndBuf() {
      priv.value.inner.secret = 2;
      profile.value.buf.writeUInt8(77, 0);
      return exposePriv.value;
    }

    return { profile, shallowFrozen, items, derivedArr, derivedMap, exposePriv, mutatePrivAndBuf };
  });

  const fort = useFortress.getStore();
  const snapFort0 = fort.$state;
  const leakedFromDraft = fort.mutatePrivAndBuf();
  assert.equal(snapFort0.profile.buf[0], 10, "live Buffer.writeUInt8 must copy-on-write");
  assert.equal(fort.profile.buf[0], 77);
  assert.equal(leakedFromDraft.secret, 2);

  // Every external escape MUST throw TypeError
  assert.throws(() => { (leakedFromDraft as unknown as { secret: number }).secret = 999; }, TypeError);
  assert.throws(() => { (fort.exposePriv as unknown as { secret: number }).secret = 999; }, TypeError);
  assert.throws(() => { (fort.profile.tags as unknown as Set<string>).add("HACK"); }, TypeError);
  assert.throws(() => { (fort.profile.tags.valueOf() as unknown as Set<string>).add("HACK"); }, TypeError);
  assert.throws(() => { (fort.profile.meta as unknown as Map<Date, unknown>).set(new Date(), {}); }, TypeError);
  assert.throws(() => { [...fort.profile.meta.keys()][0]!.setTime(0); }, TypeError);
  assert.throws(() => { fort.profile.when.setTime(0); }, TypeError);
  assert.throws(() => { (fort.profile.bytes as unknown as Uint8Array)[0] = 9; }, TypeError);
  assert.throws(() => {
    (fort.profile.bytes as unknown as Uint8Array).forEach((_v, _i, arr) => { arr[1] = 88; });
  }, TypeError);
  assert.throws(() => { (fort.profile.buf as unknown as Buffer).writeUInt8(55, 0); }, TypeError);
  fort.profile.buf.slice()[1] = 66;
  assert.equal(fort.profile.buf[1], 20, "Buffer.slice() on read-only view returns independent copy");
  assert.throws(() => { (fort.profile.dv as unknown as DataView).setUint8(0, 42); }, TypeError);
  assert.throws(() => { ((fort.shallowFrozen.nested as { secret: number }).secret = 999); }, TypeError);
  assert.throws(() => { (fort.items.byId("1")!.tags as unknown as Set<string>).add("HACK"); }, TypeError);
  assert.throws(() => { (fort.items.byId("1")!.nested as unknown as { secret: number }).secret = 888; }, TypeError);
  assert.throws(() => { (fort.derivedArr as unknown as number[]).push(999); }, TypeError);
  assert.throws(() => { (fort.derivedMap as unknown as Map<string, number>).set("hack", 42); }, TypeError);

  // Finding #5: grouped state edge cases
  const useDual = defineStore("dual-export", () => {
    const ui = state({ filter: "all" });
    return { ui, ...ui };
  });
  assert.throws(() => useDual.getStore(), /both namespaced and spread/);

  const useWithValueProp = defineStore("with-value-prop", () => {
    const field = state({ label: "Name", value: "Alice" });
    field.label.value = "Full Name"; // child write during setup before return
    function setInnerValue(v: string) {
      field.value.value = v;
    }
    function readInnerValue() {
      return { hasLabel: "label" in field.value, hasVal: "value" in field.value, val: field.value.value };
    }
    return { ...field, setInnerValue, readInnerValue };
  });
  const withVal = useWithValueProp.getStore();
  assert.equal(withVal.label, "Full Name", "setup-time child write preserved");
  assert.deepEqual(withVal.readInnerValue(), { hasLabel: true, hasVal: true, val: "Alice" });
  withVal.setInnerValue("Bob");
  assert.equal(withVal.readInnerValue().val, "Bob");
});

test("Round 3 regressions: cyclic read-only & identity, Buffer *Write/parent, Set algebra, SAB.grow, fast-plan proxies, derived ListView, live TypedArray/DataView CoW, Date.valueOf/accessors/freeze, path-key escaping, defineProperty/cloneValue, multi-list errors", () => {
  // 1. Cyclic containsMutableBuiltin read-only enforcement (Map, Set, plain-object cycle)
  const useCycles = defineStore("cycles", () => {
    const m = new Map<string, unknown>();
    const mHolder = { m };
    m.set("self", mHolder);

    const s = new Set<unknown>();
    const sHolder = { s };
    s.add(sHolder);

    const a: { b: { a: unknown } | null; m: Map<string, string> } = { b: null, m: new Map([["k", "orig"]]) };
    const b = { a };
    a.b = b;

    const pureCycle: { x: number; self?: unknown } = { x: 1 };
    pureCycle.self = pureCycle;

    const mapRef = state(m);
    const setRef = state(s);
    const objRef = state({ root: a });
    const pureRef = state(pureCycle);
    const other = state(0);
    const bumpOther = () => { other.value += 1; };
    return { mapRef, setRef, objRef, pureRef, other, bumpOther };
  });

  const cyc = useCycles.getStore();
  assert.throws(() => {
    ((cyc.$state.mapRef.get("self") as { m: Map<string, unknown> }).m).set("pwn", 123);
  }, TypeError);
  assert.throws(() => {
    ([...cyc.$state.setRef][0] as { s: Set<unknown> }).s.add("PWNED");
  }, TypeError);
  assert.throws(() => {
    ((cyc.objRef.root.b as { a: { m: Map<string, string> } }).a.m).set("k", "HACKED");
  }, TypeError);

  // 9. Cyclic plain objects keep referential identity across reads and unrelated commits
  assert.equal(cyc.pureRef, cyc.pureRef);
  const snapCyc0 = cyc.$state;
  cyc.bumpOther();
  assert.equal(cyc.$state.pureRef, snapCyc0.pureRef);

  // 2, 3, 4, 7, 8: Buffer *Write/parent, Set algebra, SAB.grow, live TypedArray callbacks/DataView CoW, Date.valueOf/accessors/Object.freeze
  const useBuiltins = defineStore("builtins-r3", () => {
    const rawMap = new Map([["k", "orig"]]);
    const buf = state(Buffer.from("hello"));
    const setWithMap = state(new Set([rawMap]));
    const sab = state(new SharedArrayBuffer(4, { maxByteLength: 16 }));
    const when = state(new Date(1000));
    const arr = state(new Uint8Array([1, 2, 3]));
    const dv = state(new DataView(new ArrayBuffer(4)));
    const accessorObj = state({
      a: 1,
      m: new Map([["x", 1]]),
      get label() { return "hi"; },
      valueOf() { return 42; }
    });

    function mutateViaUtf8Write() {
      (buf.value as unknown as { utf8Write(s: string): number }).utf8Write("WORLD");
    }
    function mutateViaTypedCallback() {
      arr.value.forEach((v, i, view) => { view[i] = v + 10; });
    }
    function mutateDataView() {
      dv.value.setUint8(0, 0x7f);
    }
    function growSab() {
      sab.value.grow(8);
    }
    return { buf, setWithMap, sab, when, arr, dv, accessorObj, mutateViaUtf8Write, mutateViaTypedCallback, mutateDataView, growSab };
  });

  const bi = useBuiltins.getStore();
  // External read-only checks
  assert.throws(() => { (bi.buf as unknown as { utf8Write(s: string): number }).utf8Write("PWNED"); }, TypeError);
  assert.throws(() => { void (bi.buf as unknown as { parent: ArrayBuffer }).parent; }, TypeError);
  assert.equal(bi.buf.toString(), "hello");

  // ES2025 Set algebra
  const [roElem] = [...bi.setWithMap];
  assert.equal(bi.setWithMap.isSupersetOf(new Set([roElem])), true);
  assert.throws(() => {
    const u = bi.setWithMap.union(new Set());
    ([...u][0] as Map<string, string>).set("k", "HACKED");
  }, TypeError);
  assert.throws(() => {
    bi.setWithMap.isSubsetOf({
      size: 10,
      has(el: unknown) {
        (el as Map<string, string>).set("k", "HACKED");
        return true;
      },
      keys() { return [][Symbol.iterator](); }
    });
  }, TypeError);

  // SharedArrayBuffer.grow read-only + live CoW
  assert.throws(() => { (bi.sab as unknown as SharedArrayBuffer).grow(16); }, TypeError);
  assert.equal(bi.sab.byteLength, 4);
  const snapBi0 = bi.$state;
  bi.growSab();
  assert.equal(snapBi0.sab.byteLength, 4);
  assert.equal(bi.sab.byteLength, 8);

  // Live Buffer.utf8Write, TypedArray.forEach, DataView.setUint8 CoW + notifications
  let notifCount = 0;
  bi.$subscribe(() => { notifCount += 1; });
  bi.mutateViaUtf8Write();
  assert.equal(snapBi0.buf.toString(), "hello");
  assert.equal(bi.buf.toString(), "WORLD");
  bi.mutateViaTypedCallback();
  assert.deepEqual(Array.from(snapBi0.arr), [1, 2, 3]);
  assert.deepEqual(Array.from(bi.arr), [11, 12, 13]);
  bi.mutateDataView();
  assert.equal(snapBi0.dv.getUint8(0), 0);
  assert.equal(bi.dv.getUint8(0), 0x7f);
  assert.equal(notifCount, 3);

  // Date.valueOf(), custom valueOf(), accessor + mutable built-in, Object.freeze
  assert.equal(bi.when.valueOf(), 1000);
  assert.equal(+bi.when, 1000);
  assert.equal(bi.accessorObj.valueOf(), 42);
  assert.equal(Number(bi.accessorObj), 42);
  assert.equal(bi.accessorObj.label, "hi");
  assert.deepEqual(Object.keys(bi.accessorObj), ["a", "m", "label", "valueOf"]);
  assert.equal(({ ...bi.accessorObj }).label, "hi");
  assert.equal(Object.isFrozen(bi.accessorObj), true);
  Object.freeze(bi.accessorObj);
  assert.deepEqual(Object.keys(bi.accessorObj), ["a", "m", "label", "valueOf"]);

  // 6. derived(() => items.value) preserves ListView methods even when items contain a Map
  const useDerivedList = defineStore("derived-list-map", () => {
    const items = list([{ id: "1", meta: new Map([["a", 1]]) }]);
    const view = derived(() => items.value);
    return { items, view };
  });
  const dl = useDerivedList.getStore();
  assert.equal(dl.view.size, 1);
  assert.deepEqual(dl.view.ids, ["1"]);
  assert.equal(dl.view.has("1"), true);
  assert.equal(dl.view.byId("1")?.meta.get("a"), 1);
  assert.throws(() => { (dl.view.byId("1")!.meta as unknown as Map<string, number>).set("a", 99); }, TypeError);

  // 10. ReactiveCache \0 path-key collision, defineProperty configurable:false, cloneValue non-enumerable preservation
  const usePathGuard = defineStore("path-guard", () => {
    const obj = state<Record<string, Record<string, number>>>({
      a: { b: 1 },
      "a\0k:b": { v: 2 }
    });
    const extra = state<Record<string, unknown>>({ visible: 1 });
    function testNulPaths() {
      void obj.value.a!.b;
      obj.value["a\0k:b"]!.v = 999;
    }
    function defineNonConfig() {
      Object.defineProperty(extra.value, "locked", { value: 42, enumerable: true, configurable: false });
    }
    function defineHiddenThenMutate() {
      Object.defineProperty(extra.value, "hidden", { value: "secret", enumerable: false, configurable: true, writable: true });
      extra.value.visible = 2;
    }
    return { obj, extra, testNulPaths, defineNonConfig, defineHiddenThenMutate };
  });
  const pg = usePathGuard.getStore();
  pg.testNulPaths();
  assert.equal(pg.obj.a!.b, 1, "nested a.b must not be mutated by embedded NUL key");
  assert.equal(pg.obj["a\0k:b"]!.v, 999);
  let defineNotifs = 0;
  pg.$subscribe(() => { defineNotifs += 1; });
  assert.throws(() => pg.defineNonConfig(), TypeError);
  assert.equal(defineNotifs, 0, "rejected defineProperty must not commit or notify");
  assert.equal("locked" in pg.extra, false);
  pg.defineHiddenThenMutate();
  assert.equal(pg.extra.visible, 2);
  assert.equal(pg.extra.hidden, "secret", "non-enumerable property must survive CoW cloneValue");

  // 11. Multi-list onAfterPublish error deferral
  const useMultiList = defineStore("multi-list-err", () => {
    const a = list([{ id: "1", v: 0 }]);
    const b = list([{ id: "1", v: 0 }]);
    function updateBoth() {
      a.upsert({ id: "1", v: 1 });
      b.upsert({ id: "1", v: 1 });
    }
    return { a, b, updateBoth };
  });
  const ml = useMultiList.getStore();
  let bNotified = false;
  const aChannel = (ml.a as unknown as Record<symbol, { subscribeKey(id: string, fn: () => void): () => void }>)[
    Object.getOwnPropertySymbols(ml.a).find((s) => s.description === "vespoli.state.listChannel")!
  ]!;
  const bChannel = (ml.b as unknown as Record<symbol, { subscribeKey(id: string, fn: () => void): () => void }>)[
    Object.getOwnPropertySymbols(ml.b).find((s) => s.description === "vespoli.state.listChannel")!
  ]!;
  aChannel.subscribeKey("1", () => { throw new Error("boom-a"); });
  bChannel.subscribeKey("1", () => { bNotified = true; });
  assert.throws(() => ml.updateBoth(), /boom-a/);
  assert.equal(bNotified, true, "second list engine must still flush when first throws");

  // 5. selection.ts fast-plan proxy traps (`in`, `hasOwn`, `Array.isArray`, returned proxy) via SSR renderToString
  const useFastEdge = defineStore("fast-edge", () => {
    const items = list([{ id: "1", name: "Ada" }]);
    const fallback = state("REAL_FALLBACK");
    return { items, fallback };
  });
  function InCheck() {
    const res = useFastEdge((s) => s.items.byId("missing")?.name ?? ("fallback" in s ? s.fallback : "WRONG_NONE"));
    return createElement("p", null, res);
  }
  function HasOwnCheck() {
    const res = useFastEdge((s) => s.items.byId("missing")?.name ?? (Object.hasOwn(s, "fallback") ? s.fallback : "WRONG_NONE"));
    return createElement("p", null, res);
  }
  function ArrayInCheck() {
    const res = useFastEdge((s) => (s.items.size > 0 && "0" in s.items ? s.items.ids.join(",") : "EMPTY"));
    return createElement("p", null, res);
  }
  function IsArrayCheck() {
    const res = useFastEdge((s) => (s.items.size > 0 && Array.isArray(s.items) ? s.items.ids.join(",") : "EMPTY"));
    return createElement("p", null, res);
  }
  function ReturnedProxyCheck() {
    const res = useFastEdge((s) => ({ item: s.items.byId("1"), all: s.items }));
    return createElement("p", null, `${res.item?.name}:${res.all.length}`);
  }
  assert.equal(renderToString(createElement(InCheck)), "<p>REAL_FALLBACK</p>");
  assert.equal(renderToString(createElement(HasOwnCheck)), "<p>REAL_FALLBACK</p>");
  assert.equal(renderToString(createElement(ArrayInCheck)), "<p>1</p>");
  assert.equal(renderToString(createElement(IsArrayCheck)), "<p>1</p>");
  assert.equal(renderToString(createElement(ReturnedProxyCheck)), "<p>Ada:1</p>");

  // Round 4 regressions:
  // 1. Set.union / symmetricDifference against a second read-only Set proxy
  const useTwoSets = defineStore("two-sets-r4", () => {
    const s1 = state(new Set([new Map([["k", "v1"]])]));
    const s2 = state(new Set([new Map([["k", "v2"]])]));
    return { s1, s2 };
  });
  const ts = useTwoSets.getStore();
  assert.throws(() => {
    ([...ts.s1.union(ts.s2)][1] as Map<string, string>).set("k", "PWNED");
  }, TypeError);
  assert.throws(() => {
    ([...ts.s1.symmetricDifference(ts.s2)][1] as Map<string, string>).set("k", "PWNED");
  }, TypeError);
  assert.equal([...ts.s2][0]!.get("k"), "v2");

  // 2. Getters and custom valueOf() returning unfrozen plain objects with nested mutable built-ins
  const hiddenGetterObj = { secret: new Map([["k", "orig"]]) };
  const hiddenValOfObj = { secret: new Map([["k", "orig"]]) };
  const useHiddenGetters = defineStore("hidden-getters-r4", () => {
    const obj = state({
      get inner() { return hiddenGetterObj; },
      valueOf() { return hiddenValOfObj; }
    });
    return { obj };
  });
  const hg = useHiddenGetters.getStore();
  assert.throws(() => { (hg.obj.inner.secret as unknown as Map<string, string>).set("k", "PWNED"); }, TypeError);
  assert.throws(() => { (hg.obj.inner as unknown as { injected: number }).injected = 123; }, TypeError);
  assert.throws(() => { ((hg.obj.valueOf() as typeof hiddenValOfObj).secret as unknown as Map<string, string>).set("k", "PWNED"); }, TypeError);
  assert.equal(hiddenGetterObj.secret.get("k"), "orig");
  assert.equal(hiddenValOfObj.secret.get("k"), "orig");

  // 3. Initial seed isolation for ArrayBuffer, DataView, and SharedArrayBuffer across external writes & $reset()
  const extAb = new ArrayBuffer(4);
  new Uint8Array(extAb)[0] = 7;
  const extDv = new DataView(new ArrayBuffer(4));
  extDv.setUint8(0, 9);
  const extSab = new SharedArrayBuffer(4, { maxByteLength: 8 });
  new Uint8Array(extSab)[0] = 11;
  const useIsolatedBufs = defineStore("isolated-bufs-r4", () => {
    const ab = state(extAb);
    const dv = state(extDv);
    const sab = state(extSab);
    function mutateDv() { dv.value.setUint8(0, 55); }
    return { ab, dv, sab, mutateDv };
  });
  const ib = useIsolatedBufs.getStore();
  new Uint8Array(extAb)[0] = 99;
  extDv.setUint8(0, 99);
  new Uint8Array(extSab)[0] = 99;
  assert.equal(new Uint8Array(ib.ab.slice(0))[0], 7);
  assert.equal(ib.dv.getUint8(0), 9);
  assert.equal(new Uint8Array(ib.sab.slice(0))[0], 11);
  ib.mutateDv();
  assert.equal(ib.dv.getUint8(0), 55);
  ib.$reset();
  assert.equal(ib.dv.getUint8(0), 9);
});

test("PR #28 Copilot regressions: caller payload isolation in list(), CoW live Map keys & Set elements, cloned initial Map keys, frozen setup constants, and strict options-store isolation & read-only boundary", () => {
  // 1. list.upsert / list.set / list(initial) never freeze caller-owned payloads in place
  const initialPayload = { id: "m0", name: "Init", tags: new Set(["t0"]) };
  const upsertPayload = { id: "m1", name: "Ada", meta: { role: "admin" }, tags: new Set(["t1"]) };
  const setPayload = { id: "m2", name: "Lin", meta: { role: "eng" }, tags: new Set(["t2"]) };
  const useIsolatedList = defineStore("isolated-list-cp", () => {
    const members = list<{ id: string; name: string; meta?: { role: string }; tags: Set<string> }>([initialPayload]);
    return {
      members,
      save: (m: typeof upsertPayload) => members.upsert(m),
      replaceAll: (arr: (typeof upsertPayload)[]) => members.set(arr)
    };
  });
  const il = useIsolatedList.getStore();
  assert.equal(Object.isFrozen(initialPayload), false);
  initialPayload.name = "CallerMutatedInit";
  initialPayload.tags.add("ext");
  assert.equal(il.members.byId("m0")?.name, "Init");
  assert.equal(il.members.byId("m0")?.tags.has("ext"), false);

  il.save(upsertPayload);
  assert.equal(Object.isFrozen(upsertPayload), false);
  assert.equal(Object.isFrozen(upsertPayload.meta), false);
  upsertPayload.name = "CallerMutatedUpsert";
  upsertPayload.meta.role = "guest";
  upsertPayload.tags.add("ext");
  assert.equal(il.members.byId("m1")?.name, "Ada");
  assert.equal(il.members.byId("m1")?.meta?.role, "admin");
  assert.equal(il.members.byId("m1")?.tags.has("ext"), false);

  il.replaceAll([setPayload]);
  assert.equal(Object.isFrozen(setPayload), false);
  setPayload.meta.role = "mutated";
  assert.equal(il.members.byId("m2")?.meta?.role, "eng");

  // 2 & 3 & 4. Initial Map key isolation + cyclic Map key/value sharing + CoW live Map key & Set element iteration
  const extKey = { id: 1, tag: "orig" };
  const extDateKey = new Date(1000);
  const useCollections = defineStore("collections-cp", () => {
    const shared = { id: 99, tag: "shared" };
    const byObj = state(new Map([[extKey, { score: 1 }], [shared, { score: 2, keyRef: shared }]]));
    const byDate = state(new Map([[extDateKey, "v0"]]));
    const itemSet = state(new Set([{ count: 1, label: "a" }, { count: 10, label: "b" }]));

    function mutateMapKeysAndValues() {
      for (const [k, v] of byObj.value) {
        k.tag = `${k.tag}-next`;
        v.score += 100;
      }
      byObj.value.forEach((v, k) => {
        k.tag = `${k.tag}!`;
        v.score += 1;
      });
    }

    function mutateSetElements() {
      for (const item of itemSet.value) {
        item.count += 1;
      }
      itemSet.value.forEach((item) => {
        item.label = item.label.toUpperCase();
      });
    }

    return { byObj, byDate, itemSet, mutateMapKeysAndValues, mutateSetElements };
  });

  const col = useCollections.getStore();
  // Finding #4: external mutation of extKey & extDateKey does NOT mutate store Map keys
  assert.equal(Object.isFrozen(extKey), false);
  extKey.tag = "EXTERNAL_MUTATION";
  extDateKey.setTime(999999);
  const snapCol0 = col.$state;
  const initEntries0 = Array.from(snapCol0.byObj.entries());
  assert.equal(initEntries0[0]![0].tag, "orig");
  assert.equal(initEntries0[1]![0], initEntries0[1]![1].keyRef, "cyclic/shared Map key-value identity preserved in clone");
  assert.equal(Array.from(snapCol0.byDate.keys())[0]!.getTime(), 1000);

  // Finding #2 & #3: live Map key & Set element mutations CoW-clone, notify, and keep prior snapshots immutable
  let colNotifs = 0;
  col.$subscribe(() => { colNotifs += 1; });
  col.mutateMapKeysAndValues();
  col.mutateSetElements();
  assert.equal(colNotifs, 2);
  assert.equal(Array.from(snapCol0.byObj.entries())[0]![0].tag, "orig");
  assert.equal(Array.from(snapCol0.byObj.entries())[0]![1].score, 1);
  assert.equal(Array.from(col.byObj.entries())[0]![0].tag, "orig-next!");
  assert.equal(Array.from(col.byObj.entries())[0]![1].score, 102);

  assert.deepEqual(Array.from(snapCol0.itemSet), [{ count: 1, label: "a" }, { count: 10, label: "b" }]);
  assert.deepEqual(Array.from(col.itemSet), [{ count: 2, label: "A" }, { count: 11, label: "B" }]);

  // 5. Exported setup-store constants are cloned, deeply frozen, and read-only wrapped
  const rawConfig = { nested: { retries: 3 }, flags: new Set(["beta"]) };
  const useWithConfig = defineStore("const-config-cp", () => {
    const count = state(0);
    return { count, config: rawConfig };
  });
  const wc = useWithConfig.getStore();
  assert.equal(Object.isFrozen(rawConfig), false);
  rawConfig.nested.retries = 999;
  rawConfig.flags.add("external");
  assert.equal(wc.config.nested.retries, 3);
  assert.equal(wc.config.flags.has("external"), false);
  assert.throws(() => { (wc.config.nested as { retries: number }).retries = 5; }, TypeError);
  assert.throws(() => { (wc.config.flags as unknown as Set<string>).add("hack"); }, TypeError);

  // 6, 7, 8. Options-store initial isolation, deeply read-only snapshots/$state/getters, and read-only public getStore()
  const extNested = { count: 1 };
  const extMap = new Map([["a", { n: 1 }]]);
  const extBuf = new Uint8Array([5, 6]);
  const useOpts = defineStore("opts-strict-cp", {
    state: () => ({ count: 0, nested: extNested, lookup: extMap, bytes: extBuf }),
    getters: {
      entriesCopy: (s) => [s.nested.count, s.bytes[0]!]
    },
    actions: {
      bumpInAction() {
        this.nested.count += 1;
        this.lookup.set("b", { n: 2 });
        this.bytes[0] = 9;
        return this.entriesCopy;
      }
    }
  });
  const opts = useOpts.getStore();
  // Finding #6: mutating caller aliases after init cannot mutate store state
  extNested.count = 999;
  extMap.set("a", { n: 999 });
  extBuf[0] = 99;
  assert.equal(opts.nested.count, 1);
  assert.equal(opts.lookup.get("a")?.n, 1);
  assert.equal(opts.bytes[0], 5);

  // Finding #7 & #8: public getStore(), $state, useStore() snapshots, and getters are deeply read-only outside actions/$patch
  assert.throws(() => { (opts.nested as { count: number }).count = 42; }, TypeError);
  assert.throws(() => { (opts.lookup as unknown as Map<string, unknown>).set("x", {}); }, TypeError);
  assert.throws(() => { (opts.bytes as unknown as Uint8Array)[0] = 42; }, TypeError);
  assert.throws(() => { (opts.$state.nested as { count: number }).count = 42; }, TypeError);
  assert.throws(() => { (opts.$state.lookup as unknown as Map<string, unknown>).set("x", {}); }, TypeError);
  assert.throws(() => { (opts.entriesCopy as unknown as number[]).push(99); }, TypeError);

  // Inside actions and $patch(fn), direct nested CoW mutations work cleanly and preserve prior snapshots
  const optSnap0 = opts.$state;
  const draftGetterVal = opts.bumpInAction();
  assert.deepEqual(draftGetterVal, [2, 9]);
  assert.throws(() => { (draftGetterVal as unknown as number[]).push(100); }, TypeError);
  assert.equal(optSnap0.nested.count, 1);
  assert.equal(optSnap0.lookup.has("b"), false);
  assert.equal(optSnap0.bytes[0], 5);
  assert.equal(opts.nested.count, 2);
  assert.equal(opts.lookup.get("b")?.n, 2);
  assert.equal(opts.bytes[0], 9);

  opts.$patch((draft) => {
    draft.nested.count += 10;
    draft.bytes[1] = 88;
  });
  assert.equal(opts.nested.count, 12);
  assert.equal(opts.bytes[1], 88);
  assert.equal(optSnap0.nested.count, 1);
});


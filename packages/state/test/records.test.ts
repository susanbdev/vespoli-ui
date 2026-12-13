import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createRecordStore } from "@susanbdev/state/records";

type Row = { readonly id: string | number; readonly label: string };

test("retains record and membership snapshots across replacements and no-ops", () => {
  const first = { id: 1, label: "first" };
  const second = { id: "1", label: "second" };
  const last = { id: 1, label: "last" };
  const store = createRecordStore<Row>([first, second, last]);
  const ids = store.getIds();

  assert.deepEqual(ids, [1, "1"]);
  assert.ok(Object.isFrozen(ids));
  assert.equal(store.get(1), last);
  assert.equal(store.get("1"), second);

  store.upsertMany([first, last]);
  store.removeMany([2, 3, 2]);
  assert.equal(store.get(1), last);
  assert.equal(store.getIds(), ids);

  store.upsertMany([last, first]);
  assert.equal(store.get(1), first);
  assert.equal(store.getIds(), ids);

  store.removeMany([1, 1]);
  assert.equal(store.get(1), undefined);
  assert.deepEqual(store.getIds(), ["1"]);
  assert.deepEqual(ids, [1, "1"]);
  store.upsertMany([last]);
  assert.deepEqual(store.getIds(), ["1", 1]);
  assert.equal(store.get(1), last);
});

test("freezes accepted records in place and supports immutable replacements", () => {
  const initial = { id: 1, label: "first", details: { available: true } };
  const store = createRecordStore([initial]);
  const snapshot = store.get(1);
  const ids = store.getIds();
  assert.equal(snapshot, initial);
  assert.ok(snapshot);
  assert.ok(Object.isFrozen(snapshot));
  assert.equal(snapshot.details, initial.details);
  assert.equal(Object.isFrozen(snapshot.details), false);
  assert.throws(() => { initial.label = "mutated"; }, TypeError);
  assert.throws(() => Object.assign(snapshot, { label: "mutated" }), TypeError);

  const replacement = { ...initial, label: "replacement" };
  store.upsertMany([replacement]);
  assert.equal(store.get(1), replacement);
  assert.equal(snapshot.label, "first");
  assert.ok(Object.isFrozen(replacement));
  assert.throws(() => { replacement.id = 2; }, TypeError);
  store.upsertMany([replacement]);
  assert.equal(store.get(1), replacement);
  assert.equal(store.getIds(), ids);
});

test("replaceMany publishes the supplied order with stable records and ID snapshots", () => {
  const first = { id: 1, label: "first" };
  const second = { id: "1", label: "second" };
  const store = createRecordStore<Row>([first, second]);
  const original = store.getIds();
  store.replaceMany(new Set([second, first]));
  const ordered = store.getIds();
  assert.deepEqual(ordered, ["1", 1]);
  assert.deepEqual(original, [1, "1"]);
  assert.equal(store.get(1), first);
  assert.equal(store.get("1"), second);

  const changed = { ...first, label: "changed" };
  store.replaceMany([second, changed]);
  assert.equal(store.getIds(), ordered);
  assert.equal(store.get(1), changed);
  assert.ok(Object.isFrozen(changed));
  store.replaceMany([second, changed]);
  assert.equal(store.getIds(), ordered);

  const discarded = { id: 2, label: "discarded" };
  const added = { id: 2, label: "added" };
  store.replaceMany([discarded, second, added]);
  assert.deepEqual(store.getIds(), [2, "1"]);
  assert.equal(store.get(1), undefined);
  assert.equal(store.get("1"), second);
  assert.equal(store.get(2), added);
  assert.ok(!Object.isFrozen(discarded));
  store.replaceMany([]);
  const empty = store.getIds();
  assert.deepEqual(empty, []);
  store.replaceMany([]);
  assert.equal(store.getIds(), empty);
});

test("a failed input iterator leaves all batch operations unchanged", () => {
  const first = { id: 1, label: "first" };
  const replacement = { id: 1, label: "replacement" };
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  const failure = new Error("input stopped");

  function* upserts() {
    yield replacement;
    yield { id: 2, label: "addition" };
    assert.equal(store.get(1), first);
    assert.equal(store.get(2), undefined);
    assert.equal(store.getIds(), ids);
    throw failure;
  }

  function* removals() {
    yield 1;
    assert.equal(store.get(1), first);
    assert.equal(store.getIds(), ids);
    throw failure;
  }

  assert.throws(() => store.upsertMany(upserts()), (error) => error === failure);
  assert.throws(() => store.replaceMany(upserts()), (error) => error === failure);
  assert.throws(() => store.removeMany(removals()), (error) => error === failure);
  assert.equal(store.get(1), first);
  assert.equal(store.get(2), undefined);
  assert.equal(store.getIds(), ids);
  assert.equal(Object.isFrozen(replacement), false);
});

test("rejects invalid record IDs before applying a batch", () => {
  const first = { id: 1, label: "first" };
  const missingId = { label: "missing ID" } as Row;
  const invalidId = { id: null, label: "invalid ID" } as unknown as Row;
  const addition = { id: 2, label: "addition" };
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  for (const invalid of [missingId, invalidId, { id: NaN, label: "NaN" },
    { id: Infinity, label: "infinite" }, { id: -Infinity, label: "negative infinite" }]) {
    assert.throws(() => createRecordStore<Row>([addition, invalid]), TypeError);
    assert.throws(() => store.upsertMany([addition, invalid]), TypeError);
    assert.throws(() => store.replaceMany([addition, invalid]), TypeError);
  }
  for (const invalid of [NaN, Infinity, -Infinity]) {
    assert.throws(() => store.removeMany([1, invalid]), TypeError);
  }
  assert.equal(store.get(1), first);
  assert.equal(store.get(2), undefined);
  assert.equal(store.getIds(), ids);
  assert.equal(Object.isFrozen(addition), false);
});

test("requires an own ID data property without invoking getters", () => {
  let getterReads = 0;
  function readAccessor() {
    getterReads++;
    return 2;
  }

  const accessor = { get id() { return readAccessor(); }, label: "accessor" };
  const inherited = Object.create(accessor) as Row;
  const first = { id: 1, label: "first" };
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  const replacement = { id: 1, label: "replacement" };
  for (const invalid of [accessor, inherited]) {
    assert.throws(() => createRecordStore<Row>([replacement, invalid]), /own ID data property/);
    assert.throws(() => store.upsertMany([replacement, invalid]), /own ID data property/);
    assert.throws(() => store.replaceMany([replacement, invalid]), /own ID data property/);
  }

  function* records() {
    const changing = { id: 2, label: "changing" };
    yield replacement;
    yield changing;
    Object.defineProperty(changing, "id", { get: readAccessor });
  }

  assert.throws(() => store.upsertMany(records()), /own ID data property/);
  assert.equal(getterReads, 0);
  assert.equal(Object.isFrozen(replacement), false);
  assert.equal(store.get(1), first);
  assert.equal(store.getIds(), ids);
});

test("rejects reusable or changed IDs before freezing or inserting records", () => {
  const existing = { id: 1, label: "first" };
  const store = createRecordStore<Row>([existing]);
  const ids = store.getIds();
  const ingest = [
    (rows: Iterable<Row>) => createRecordStore(rows),
    (rows: Iterable<Row>) => store.upsertMany(rows),
    (rows: Iterable<Row>) => store.replaceMany(rows)
  ];

  for (const apply of ingest) {
    for (const reuse of [false, true]) {
      const changed = { id: 2, label: "changed" };
      const unaffected = { id: 4, label: "unaffected" };
      function* rows() {
        yield unaffected;
        yield changed;
        changed.id = 3;
        if (reuse) yield changed;
      }

      assert.throws(() => apply(rows()), /Record ID changed/);
      assert.equal(Object.isFrozen(changed), false);
      assert.equal(Object.isFrozen(unaffected), false);
      assert.equal(store.get(1), existing);
      assert.equal(store.get(2), undefined);
      assert.equal(store.get(3), undefined);
      assert.equal(store.get(4), undefined);
      assert.equal(store.getIds(), ids);
    }
  }
});

test("validates the retained record when a batch repeats an ID", () => {
  const discarded = { id: 1, label: "discarded" };
  const retained = { id: 1, label: "retained" };
  function* rows() {
    yield discarded;
    yield retained;
    discarded.id = 2;
  }

  const store = createRecordStore(rows());
  assert.deepEqual(store.getIds(), [1]);
  assert.equal(store.get(1), retained);
  assert.equal(Object.isFrozen(retained), true);
  assert.equal(Object.isFrozen(discarded), false);
});

test("treats signed zero as the same ID", () => {
  const zero = { id: -0, label: "zero" };
  function* rows() {
    yield zero;
    zero.id = 0;
    yield zero;
  }

  const store = createRecordStore(rows());
  const ids = store.getIds();
  store.upsertMany([zero]);
  assert.deepEqual(ids, [0]);
  assert.equal(store.getIds(), ids);
  assert.equal(store.get(-0), zero);
  store.removeMany([-0]);
  assert.deepEqual(store.getIds(), []);
});

test("a record that cannot be frozen leaves store state unchanged", () => {
  const first = { id: 1, label: "first" };
  const blocked = new Proxy({ id: 2, label: "blocked" }, {
    preventExtensions: () => false
  });
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  assert.throws(() => store.upsertMany([{ id: 1, label: "replacement" }, blocked]), TypeError);
  assert.throws(() => store.replaceMany([{ id: 3, label: "new" }, blocked]), TypeError);
  assert.equal(store.get(1), first);
  assert.equal(store.get(2), undefined);
  assert.equal(store.get(3), undefined);
  assert.equal(store.getIds(), ids);
});

test("an ID changed by freezing leaves store state unchanged", () => {
  function changingRecord() {
    return new Proxy({ id: 2, label: "changing" }, {
      preventExtensions(target) {
        target.id = 3;
        return Reflect.preventExtensions(target);
      }
    });
  }

  const first = { id: 1, label: "first" };
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  assert.throws(() => createRecordStore([changingRecord()]), /ID changed while freezing/);
  assert.throws(() => store.upsertMany([{ id: 1, label: "replacement" }, changingRecord()]), /ID changed while freezing/);
  assert.throws(() => store.replaceMany([changingRecord()]), /ID changed while freezing/);
  assert.equal(store.get(1), first);
  assert.equal(store.get(2), undefined);
  assert.equal(store.get(3), undefined);
  assert.equal(store.getIds(), ids);
});

test("renders record and membership snapshots on the server", () => {
  const store = createRecordStore<Row>([{ id: 1, label: "first" }, { id: "2", label: "second" }]);

  function Rows() {
    const ids = store.useIds();
    const row = store.useRecord(1);
    const missing = store.useRecord("missing");
    return createElement("output", null, `${ids.join(",")}:${row?.label}:${missing ?? "missing"}`);
  }

  assert.equal(renderToString(createElement(Rows)), "<output>1,2:first:missing</output>");
});

test("an empty browser seed remains empty for delayed hydration reads", () => {
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
  try {
    const store = createRecordStore<Row>([]);
    const loaded = Array.from({ length: 1_000 }, (_, id) => ({ id, label: String(id) }));
    store.upsertMany(loaded);
    store.removeMany([0, 999]);
    store.upsertMany([{ id: 0, label: "reinserted" }]);
    assert.equal(store.getIds().length, 999);
    assert.equal(store.get(0)?.label, "reinserted");

    function Rows() {
      const ids = store.useIds();
      const row = store.useRecord(0);
      return createElement("output", null, `${ids.length}:${row?.label ?? "missing"}`);
    }

    assert.equal(renderToString(createElement(Rows)), "<output>0:missing</output>");
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});

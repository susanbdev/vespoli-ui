import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createRecordStore } from "@vespoli/state/records";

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

test("a failed input iterator leaves both batch operations unchanged", () => {
  const first = { id: 1, label: "first" };
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  const failure = new Error("input stopped");

  function* upserts() {
    yield { id: 1, label: "replacement" };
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
  assert.throws(() => store.removeMany(removals()), (error) => error === failure);
  assert.equal(store.get(1), first);
  assert.equal(store.get(2), undefined);
  assert.equal(store.getIds(), ids);
});

test("rejects invalid record IDs before applying a batch", () => {
  const first = { id: 1, label: "first" };
  const missingId = { label: "missing ID" } as Row;
  const invalidId = { id: null, label: "invalid ID" } as unknown as Row;
  const store = createRecordStore<Row>([first]);
  const ids = store.getIds();
  assert.throws(() => createRecordStore<Row>([first, missingId]), TypeError);
  assert.throws(() => store.upsertMany([{ id: 2, label: "addition" }, invalidId]), TypeError);
  assert.equal(store.get(1), first);
  assert.equal(store.get(2), undefined);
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

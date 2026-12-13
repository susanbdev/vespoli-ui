import type { Immutable } from "@susanbdev/state";
import { createRecordStore, type RecordSnapshot, type RecordStore } from "@susanbdev/state/records";

type Item<T> = { id: string; row: T };

function useRow<T>(rows: RecordStore<Item<T>>, id: string, present: (row: Immutable<T>) => string) {
  const entry: RecordSnapshot<Item<T>> | undefined = rows.get(id);
  const current: Immutable<T> | undefined = entry?.row;
  const selected: Immutable<T> | undefined = rows.useRecord(id)?.row;
  return { current, label: selected === undefined ? undefined : present(selected) };
}

const items = createRecordStore([{ id: "one", row: { tags: ["first"] } }]);
const displayed = useRow(items, "one", (row) => {
  // @ts-expect-error A presenter cannot mutate a snapshot.
  row.tags.push("second");
  return row.tags.join(", ");
});
// @ts-expect-error Imperative reads retain the same nested readonly projection.
displayed.current?.tags.pop();

type Row = { readonly id: number; label: string };

const store = createRecordStore<Row>(new Set([{ id: 1, label: "first" }]));
const first: Readonly<Row> | undefined = store.get(1);
const ids: readonly number[] = store.getIds();
store.upsertMany([{ id: 2, label: "second" }]);
store.replaceMany(new Set([{ id: 3, label: "third" }]));
store.removeMany(new Set([2]));

// @ts-expect-error The ID must match the record's ID type.
store.get("1");
// @ts-expect-error An upsert requires a complete record.
store.upsertMany([{ id: 3 }]);
// @ts-expect-error Replacements require the store's ID type.
store.replaceMany([{ id: "3", label: "third" }]);
// @ts-expect-error Returned records are read-only.
if (first) first.label = "changed";

function useRows() {
  const selected: Row | undefined = store.useRecord(1);
  const members: readonly number[] = store.useIds();
  // @ts-expect-error ID snapshots are read-only.
  members.push(3);
  return { selected, members };
}

const nested = createRecordStore([{
  id: "nested", details: { tags: ["ready"], flags: { active: true } }, bytes: new Uint8Array([1])
}]);
const snapshot = nested.get("nested");
if (snapshot) {
  const shape: { readonly details: { readonly tags: readonly string[]; readonly flags: { readonly active: boolean } } } = snapshot;
  nested.upsertMany([snapshot]);
  nested.replaceMany([snapshot]);
  createRecordStore<{ id: string; details: { tags: string[]; flags: { active: boolean } } }>([snapshot]);
  nested.upsertMany([{ ...snapshot, details: { ...snapshot.details, tags: [...shape.details.tags, "new"] } }]);
  // @ts-expect-error Nested arrays can only be replaced.
  snapshot.details.tags.push("changed");
  // @ts-expect-error Nested properties are read-only.
  snapshot.details.flags.active = false;
  // @ts-expect-error Published typed arrays expose a readonly view.
  snapshot.bytes.fill(2);
}

void first;
void ids;
void useRows;

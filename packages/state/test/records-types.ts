import { createRecordStore } from "@vespoli/state/records";

type Row = { readonly id: number; label: string };

const store = createRecordStore<Row>(new Set([{ id: 1, label: "first" }]));
const first: Readonly<Row> | undefined = store.get(1);
const ids: readonly number[] = store.getIds();
store.upsertMany([{ id: 2, label: "second" }]);
store.removeMany(new Set([2]));

// @ts-expect-error The ID must match the record's ID type.
store.get("1");
// @ts-expect-error An upsert requires a complete record.
store.upsertMany([{ id: 3 }]);
// @ts-expect-error Returned records are read-only.
if (first) first.label = "changed";

function useRows() {
  const selected: Row | undefined = store.useRecord(1);
  const members: readonly number[] = store.useIds();
  // @ts-expect-error ID snapshots are read-only.
  members.push(3);
  return { selected, members };
}

void first;
void ids;
void useRows;

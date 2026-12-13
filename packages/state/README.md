# Vespoli State

`@susanbdev/state` provides Pinia-style stores for React 18 and 19.
Declare `state`, `getters`, and `actions`, then call your store hook directly
from a component. React is the only runtime peer.

## Quickstart

Before publication, use the [local archive](#develop-and-release). Source-linked
apps can keep their local dependency path. Update the dependency name, import
paths and any resolver aliases together for `@susanbdev/state` and
`@susanbdev/state/records`. The store APIs are unchanged.

Once the package is available on npm, install it in your React app.

```sh
npm install @susanbdev/state
```

Define and use a store.

```tsx
import { defineStore } from "@susanbdev/state";

export const useCounterStore = defineStore("counter", {
  state: () => ({ count: 0 }),
  getters: {
    double: (state) => state.count * 2
  },
  actions: {
    increment() {
      this.count++;
    }
  }
});

export function Counter() {
  const double = useCounterStore((store) => store.double);
  const increment = useCounterStore((store) => store.increment);
  return <button onClick={increment}>Double: {double}</button>;
}
```

Call `useCounterStore()` for the whole store snapshot. A store update
rerenders a selector subscriber only when its result changes. Selectors use
`Object.is` by default. For a selector that returns an object, pass
`{ equal: (left, right) => left.count === right.count }` as the second
argument, or select each value separately. Selectors and getters are pure.

## Updating state

Inside an action, assign declared fields through `this`. Outside React,
`useCounterStore.getStore()` returns the live store. React hook results and
`$state` are read-only snapshots.

```ts
const counter = useCounterStore.getStore();

const unsubscribe = counter.$subscribe((state) => console.log(state.count));
counter.increment();
counter.$patch({ count: 10 });
counter.$patch((state) => {
  state.count += 2;
});
counter.$reset();
unsubscribe();
```

Declare each top-level field in the state factory, including fields whose
initial value is `undefined`. Object patches are shallow. Replace nested
values through a top-level assignment, for example
`this.items = [...this.items, item]`. Treat nested values as immutable after
passing them to a store. TypeScript exposes nested state and getter results
as read-only. The runtime freezes the top-level snapshot and shares nested
references, including binary buffers. Avoid mutation through aliases,
callbacks, or custom object methods. Copy a nested value before editing it.

Binary data is shared by reference. Give the store exclusive ownership of
the bytes you publish. If a producer will keep writing, copy its data before
publication, including data backed by shared memory. TypeScript treats the
backing buffer, callback and reducer views, `subarray()` and Node
`Buffer.slice()` as borrowed, read-only aliases. The runtime does not copy,
proxy or freeze the bytes. Writes through another alias change existing
snapshots without notifying subscribers. To edit, use a typed array's
`slice()`, `map()` or `filter()`, or `Buffer.from(existingBuffer)` for Node
Buffers. Write to that owned copy and replace the field.

An action or function patch publishes its synchronous writes together. Writes
after an `await` publish separately unless grouped with another `$patch`. Writes
made before an action throws are committed. Function patches return their
callback result, including promises, so callers can await async patches and
handle rejections.

When an operation and a synchronous subscriber both fail, the caller receives
an `AggregateError` with the operation error as its `cause` and the first subscriber
error as its second entry. A single failure is reported directly.
Subscribers run synchronously. A write from a subscriber starts another
round after the current one. Subscription changes take effect in the next
round, and disposal can be called more than once.

## Isolated stores and SSR

Without a scope, each store definition has one lazy singleton for its lifetime.
Use a fresh `createStoreScope()` for each server request, test, or independent
tree. Pass the same scope to hooks and imperative calls within that tree.
When hydrating, initialize the server and client scopes with the same seed.
Pass a synchronous initializer to `createStoreScope` for per-request data.
Load request data before creating the scope and move any SSR seed `$patch`
calls into the initializer. The scope captures the seed when the initializer
finishes. Stores created outside an initializer use their state factory for
the seed. Later writes update the live store, even before the first client
hydration read. Each
Suspense boundary reads the seed during hydration and then catches up to the
live store. In React Server Components frameworks, import the package from
client modules.

```tsx
import { createStoreScope, type StoreScope } from "@susanbdev/state";
import { useCounterStore } from "./counter";

export function createCounterScope(count: number) {
  return createStoreScope((scope) => {
    useCounterStore.getStore(scope).$patch({ count });
  });
}

export function ScopedCounter({ scope }: { scope: StoreScope }) {
  const count = useCounterStore((store) => store.count, { scope });
  return <output>{count}</output>;
}
```

## Large record collections

Use `@susanbdev/state/records` for lists with thousands of records. It stores
records by ID and updates existing records in place in the index. Each React
row can subscribe to its own record. The ID list updates only when membership
or order changes.

```tsx
import { createRecordStore } from "@susanbdev/state/records";

type Customer = { id: string; name: string };
const customers = createRecordStore<Customer>();

customers.upsertMany([
  { id: "c1", name: "Avery" },
  { id: "c2", name: "Morgan" }
]);

function CustomerName({ id }: { id: string }) {
  const customer = customers.useRecord(id);
  return <span>{customer?.name}</span>;
}
```

Pass an iterable to `createRecordStore` to seed records. Use `get(id)` for
imperative lookup and `useIds()` or `getIds()` for the insertion-ordered ID
list. Each record needs its own `id` data property with a string or finite
number value. `upsertMany(records)` inserts or replaces by ID without moving
existing IDs. Use `removeMany(ids)` to delete records in batches.

`replaceMany(records)` replaces the whole collection in iterable order,
removing omitted IDs. Pass an empty iterable to clear it. For repeated IDs,
the first occurrence sets the position and the last supplies the record.
Reuse `get(id)` results for unchanged rows. Reordering those objects publishes
one new ID list without waking their row subscribers. With the same IDs in
the same order, the ID snapshot stays identical even when a row changes.

The store shallow-freezes each accepted object
in place. Pass a new record object for edits and replace any nested values
that changed. A failed iterable, invalid record or failed freeze leaves the
index unchanged. All three operations publish the complete batch before
notifying rows or ID-list subscribers.

Use `RecordSnapshot<T>` for a record and `Immutable<T>` for its nested data.
Generic readers and presenters can share the same read-only type.

```ts
import type { Immutable } from "@susanbdev/state";
import type { RecordSnapshot, RecordStore } from "@susanbdev/state/records";

type Item<T> = { id: string; row: T };

function readRow<T>(records: RecordStore<Item<T>>, id: string): Immutable<T> | undefined {
  const item: RecordSnapshot<Item<T>> | undefined = records.get(id);
  return item?.row;
}

function useLabel<T>(records: RecordStore<Item<T>>, id: string, present: (row: Immutable<T>) => string) {
  const item = records.useRecord(id);
  return item && present(item.row);
}
```

For long tables, use the ID list to render a page or visible window, then
subscribe each visible row with `useRecord(id)`. Batch insertions and
deletions so the ID snapshot only needs to rebuild once per batch. Each
collection is an in-memory instance. For server rendering, create one per
request and pass the same records in the same order to the client
`createRecordStore(initial)` call. Move seed records supplied by an early
`upsertMany` into that constructor call. In the browser, the store retains
original values for changed seed records and the original ID order for delayed
boundaries, for the life of that instance. Unmounted rows release their subscriptions.

Run `npm --prefix packages/state run bench:records` to measure workloads
with 10,000 and 50,000 records. [Record benchmarks](bench/RECORDS.md)

## Develop and release

From the repository root, install the pinned build and test tools through
the root lockfile, then test and pack the state package.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm --prefix packages/state test
npm pack ./packages/state
```

After building, run the suites separately with
`npm --prefix packages/state run test:unit` and
`npm --prefix packages/state run test:e2e`. The end-to-end suite runs
in Chromium and covers selector updates, scoped state, and hydration.

Install the resulting `susanbdev-state-0.1.0.tgz` in a React app to try the
same files that ship to npm. The archive includes the minified ESM build,
TypeScript declarations, and the repository license.

The release smoke test installs that exact archive in fresh projects with
React 18 and 19 and exercises the public runtime, TypeScript entry points,
and Chromium end-to-end tests on each version.

```sh
npm --prefix packages/state run test:package -- "$PWD/susanbdev-state-0.1.0.tgz"
```

### Performance

Run `npm --prefix packages/state run bench` to build and measure the
package. After building, run `node packages/state/bench/run.ts --json` from
the repository root for machine-readable metrics and an artifact fingerprint.
See the [baseline](bench/BASELINE.md) for workloads and comparison details.

### npm publication

The [shared release guide](https://github.com/susanbdev/vespoli-ui/blob/main/RELEASING.md)
covers clean consumer testing, private candidate downloads, owner controls
and independent release approval. Select `state`. The release environment
is `npm-state` and the signed tag prefix is `state/v`.

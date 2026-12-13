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

Use `prepare`, `verify`, and `publish` in the manual release workflow.
Every release starts with a reviewed pull request. A human signer tags the
merged source, and an environment reviewer approves live publication.
[Release workflow](../../.github/workflows/publish-state.yml)

#### Owner setup

1. **Release source.** npm provenance requires an owner-approved public
   source. Use the canonical Vespoli UI repository only after its owner approves public visibility. Before preparing
   a version, review the package repository URL and directory, workflow
   repository guard, owner and repository IDs, and npm publisher together.
   They must identify the same source that builds and signs the release.
   A source change requires a separate review from the version and changelog.
   [npm provenance](https://docs.npmjs.com/generating-provenance-statements)
2. **npm ownership.** Have the `@susanbdev` owner confirm active account
   access, 2FA, package registration, write access to `@susanbdev/state`
   and permission to manage Trusted Publishing. If registration is needed,
   agree on a provenance-compatible first registration with the owner before
   taking any public action.
3. **GitHub controls.** Allow branches matching `chore/release/state-v*`
   and require pull request checks on `main`. For
   `refs/tags/state/v*`, use an active organization ruleset targeting
   this repository with the creation restriction and only
   `OrganizationAdmin` and its `Always` bypass. Use a separate active
   organization ruleset that prevents updates and deletions with no bypass actors.
   Configure the `npm-state` environment with a required reviewer,
   **Prevent self-review**, and administrator bypass disabled. Allow
   deployments from the explicit branch `main`.
   [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
   | [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
4. **Release signer.** Store the trusted signer's armored OpenPGP public
   certificate as the repository variable `STATE_SIGNER_PUBLIC_KEY` and
   the corresponding fingerprint as `STATE_SIGNER_FINGERPRINT`. Use the
   signer's local OpenPGP setup for annotated tag signing.

When the source and package are eligible, authorize the GitHub-hosted
workflow in npm's package settings. Match the repository, workflow
filename, and environment exactly. With npm 11.19.1, the maintainer can
also configure it from the CLI. Set `release_repository` to the approved
public source in `owner/repository` form.

```sh
npm trust github @susanbdev/state --repository "${release_repository:?}" \
  --file publish-state.yml --environment npm-state --allow-publish
```

Complete the first successful publish within two days of setup to bind the
trusted publisher to the source repository. Set the repository variable
`STATE_PUBLICATION_ENABLED` to exactly `true` after the owner approves
publication and verifies the source, npm publisher, and GitHub controls.
[npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers)

#### Run a release

1. Dispatch `prepare` on `main` with a `patch`, `minor`, or `major`
   `bump` and one release note per line in `notes`. The release branch
   is `chore/release/state-vX.Y.Z`.
   GitHub's **Allow GitHub Actions to create and approve pull requests**
   setting permits automatic PR creation. If the owner leaves it off,
   open the PR from the release branch. For a PR created with the workflow
   token, use **Approve workflows to run** if GitHub requests it. Review the
   exact candidate and its performance evidence, then merge after CI succeeds.
   If `main` advances, close the stale PR and delete its release branch before
   preparing the same version again.
   [GitHub workflow approvals](https://docs.github.com/en/actions/concepts/security/github_token#when-github_token-triggers-workflow-runs)
2. Wait for the successful `ci` push run on the merged `main` commit.
   From the signed-off source, have a GitHub settings-authorized operator
   capture the active tag rules and include the command's proof line in
   the OpenPGP-signed annotated tag message. Use the approved public
   repository and its numeric repository and owner IDs.

   ```sh
   proof=$(node scripts/release/check-rules.mjs snapshot \
     "${release_repository:?}" "${repository_id:?}" "${owner_id:?}" state) &&
   git -c gpg.format=openpgp tag -s -u "$signer_fingerprint" \
     -m "@susanbdev/state $version" -m "$proof" "state/v$version" "$release_sha" &&
   git push origin "refs/tags/state/v$version"
   ```

   Use the package manifest version, merged commit SHA, and authorized
   signer fingerprint for `version`, `release_sha`, and
   `signer_fingerprint`. The tag and its proof are immutable.
3. Dispatch `verify` from `main` with that `version` and the successful
   `ci_run_id`. Review the archive digest and packed-consumer results. The
   signed commit must remain the current protected `main` head through
   verification and publication.
4. Dispatch `publish` from the same `main` commit with the same inputs
   and approve the `npm-state` deployment. Check the registry version,
   archive integrity, and provenance against the release run.
   [Verify npm provenance](https://docs.npmjs.com/generating-provenance-statements#verifying-provenance-attestations)

To reuse the release scripts for another VUI package, give it a changelog,
add its version classification to `ci.yml`, and use `publish-<directory>.yml`
with that package's name, directory, signer, environment, and tag rules. Match
that workflow filename and environment in npm Trusted Publishing.

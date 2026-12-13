import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { defineStore } from "@susanbdev/state";
import { createRecordStore } from "@susanbdev/state/records";

type Row = Readonly<{ id: string; value: number }>;
type Collection = {
  get: (id: string) => Row | undefined;
  getIds: () => readonly string[];
  upsertMany: (rows: readonly Row[]) => void;
};
type Create = (initial: readonly Row[]) => Collection;
type Work = { run: () => void; verify: () => void };
type Workload = { operation: string; iterations: number; prepare: (create: Create) => Work };

function copyRows(rows: readonly Row[]): Row[] {
  return rows.map(({ id, value }) => ({ id, value }));
}

function createArrayStore(initial: readonly Row[]): Collection {
  const store = defineStore("array-records", { state: () => ({ rows: initial }) }).getStore();

  return {
    get: (id) => store.rows.find((row) => row.id === id),
    getIds: () => store.rows.map((row) => row.id),
    upsertMany(updates) {
      if (updates.length === 1) {
        const row = updates[0]!;
        const index = store.rows.findIndex(({ id }) => id === row.id);
        const next = store.rows.slice();
        if (index < 0) next.push(row);
        else next[index] = row;
        store.rows = next;
        return;
      }

      const replacements = new Map(updates.map((row) => [row.id, row]));
      const next = store.rows.map((row) => {
        const replacement = replacements.get(row.id);
        if (!replacement) return row;
        replacements.delete(row.id);
        return replacement;
      });
      for (const row of replacements.values()) next.push(row);
      store.rows = next;
    }
  };
}

function prepareUpdates(initial: readonly Row[], batches: number, batchSize: number): Workload {
  const templates = Array.from({ length: batches }, (_, batch) =>
    Array.from({ length: batchSize }, (_, offset) => {
      const index = batch * batchSize + offset;
      const row = initial[(index * 7919 + 1297) % initial.length]!;
      return { id: row.id, value: -(index + 1) };
    })
  );

  return {
    operation: batchSize === 1 ? "point replacement" : `batch replacement (${batchSize} records)`,
    iterations: batches,
    prepare(create) {
      const store = create(copyRows(initial));
      const updates = templates.map(copyRows);
      return {
        run: () => { for (const batch of updates) store.upsertMany(batch); },
        verify() {
          for (const batch of updates) {
            const first = batch[0]!;
            const last = batch[batch.length - 1]!;
            assert.equal(store.get(first.id)?.value, first.value);
            assert.equal(store.get(last.id)?.value, last.value);
          }
          assert.deepEqual(store.getIds(), initial.map(({ id }) => id));
        }
      };
    }
  };
}

function prepareWorkloads(size: number): Workload[] {
  const initial = Object.freeze(Array.from({ length: size }, (_, value) => ({
    id: `record-${value * 3 + 17}`,
    value
  })));
  const ids = initial.map(({ id }) => id);
  const checks = Array.from({ length: 2_000 }, (_, index) =>
    index % 20 === 0 ? { id: "missing", value: -1 } : initial[(index * 7919 + 1297) % size]!
  );
  const expected = checks.reduce((sum, { value }) => sum + value, 0);

  return [
    { operation: "initialize store", iterations: 10, prepare(create) {
      const inputs = Array.from({ length: 10 }, () => copyRows(initial));
      const stores: Collection[] = [];
      return {
        run() {
          for (const input of inputs) stores.push(create(input));
        },
        verify() {
          assert.equal(stores.length, 10);
          for (const store of stores) {
            assert.deepEqual(store.getIds(), ids);
            assert.equal(store.get(ids[0]!)?.value, 0);
            assert.equal(store.get(ids[size - 1]!)?.value, size - 1);
          }
        }
      };
    } },
    { operation: "initialize and list IDs", iterations: 10, prepare(create) {
      const inputs = Array.from({ length: 10 }, () => copyRows(initial));
      const snapshots: (readonly string[])[] = [];
      return {
        run() {
          for (const input of inputs) snapshots.push(create(input).getIds());
        },
        verify() {
          assert.equal(snapshots.length, 10);
          for (const snapshot of snapshots) assert.deepEqual(snapshot, ids);
        }
      };
    } },
    { operation: "lookup (5% missing)", iterations: checks.length, prepare(create) {
      const store = create(copyRows(initial));
      let sum = 0;
      return {
        run() {
          for (const { id } of checks) sum += store.get(id)?.value ?? -1;
        },
        verify: () => assert.equal(sum, expected)
      };
    } },
    prepareUpdates(initial, 500, 1),
    prepareUpdates(initial, 16, 500)
  ];
}

const warmups = 2;
const samples = 7;
const stores = [
  { name: "indexed", create: (initial: readonly Row[]) => createRecordStore(initial) },
  { name: "array", create: createArrayStore }
];

function measure(size: number, { operation, iterations, prepare }: Workload) {
  const results = new Map(stores.map(({ name }) => [name, [] as number[]]));
  for (let sample = 0; sample < warmups + samples; sample++) {
    const order = sample % 2 === 0 ? stores : [...stores].reverse();
    for (const { name, create } of order) {
      const { run, verify } = prepare(create);
      const start = performance.now();
      run();
      const elapsed = performance.now() - start;
      verify();
      if (sample >= warmups) results.get(name)!.push(elapsed);
    }
  }

  return {
    size, operation, iterations,
    results: Array.from(results, ([name, times]) => {
      times.sort((a, b) => a - b);
      return { name, medianMs: times[Math.floor(samples / 2)]!, minMs: times[0]!, maxMs: times[samples - 1]! };
    })
  };
}

const { values } = parseArgs({ options: { json: { type: "boolean" } } });
const bundle = readFileSync(new URL(import.meta.resolve("@susanbdev/state/records")));
const report = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  cpu: cpus()[0]?.model,
  bundle: {
    sha256: createHash("sha256").update(bundle).digest("hex"),
    bytes: bundle.length,
    gzipBytes: gzipSync(bundle, { level: 9 }).length
  },
  warmups, samples,
  workloads: [10_000, 50_000].flatMap((size) => prepareWorkloads(size).map((workload) => measure(size, workload)))
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`@susanbdev/state/records benchmark on ${report.node} (${report.platform}/${report.arch}, ${report.cpu})`);
  console.log(`${warmups} warmups and ${samples} samples per workload. Records bundle: ${report.bundle.gzipBytes} gzip bytes.`);
  console.table(report.workloads.map(({ size, operation, iterations, results }) => ({
    records: size, operation, iterations,
    ...Object.fromEntries(results.map(({ name, medianMs }) => [`${name} median ms`, medianMs.toFixed(3)]))
  })));
}

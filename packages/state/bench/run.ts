import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const { values } = parseArgs({
  options: { entry: { type: "string" }, json: { type: "boolean" } }
});
const entry = values.entry ? pathToFileURL(values.entry) : new URL("../dist/index.js", import.meta.url);
const { createStoreScope, defineStore } = await import(entry.href) as typeof import("@susanbdev/state");

function defineCounter() {
  return defineStore("counter", {
    state: () => ({ count: 0, other: 1 }),
    getters: { double: ({ count }) => count * 2 },
    actions: { advance() { this.count++; this.other++; } }
  });
}

type Counter = ReturnType<ReturnType<typeof defineCounter>["getStore"]>;
type Work = { run: () => void; verify: () => void };
type Workload = { name: string; iterations: number; prepare: (count: number) => Work };

function repeat(count: number, step: (index: number) => void) {
  for (let index = 0; index < count; index++) step(index);
}

function read(name: string, select: (store: Counter) => number): Workload {
  return { name, iterations: 1_000_000, prepare(count) {
    const store = defineCounter().getStore();
    store.count = 1;
    let sum = 0;
    const expected = select(store) * count;
    return {
      run: () => repeat(count, () => { sum += select(store); }),
      verify: () => assert.equal(sum, expected)
    };
  } };
}

function update(
  name: string,
  step: (store: Counter, index: number) => void,
  expected: (count: number) => number = (count) => count,
  subscribers = 0,
  iterations = 100_000
): Workload {
  return { name, iterations, prepare(count) {
    const store = defineCounter().getStore();
    let notifications = 0;
    let lastSeen = 0;
    const listener = (state: Counter["$state"]) => { notifications++; lastSeen = state.count; };
    repeat(subscribers, () => store.$subscribe(listener));
    return {
      run: () => repeat(count, (index) => step(store, index)),
      verify: () => {
        assert.equal(store.count, expected(count));
        assert.equal(notifications, count * subscribers);
        if (subscribers) assert.equal(lastSeen, store.count);
      }
    };
  } };
}

function churn(iterations: number): Workload {
  return { name: `subscribe + unsubscribe (${iterations} pairs)`, iterations, prepare(count) {
    const store = defineCounter().getStore();
    const stops: (() => void)[] = [];
    let notifications = 0;
    const listener = () => { notifications++; };
    return {
      run: () => {
        repeat(count, () => { stops.push(store.$subscribe(listener)); });
        for (const stop of stops) stop();
      },
      verify: () => {
        assert.equal(stops.length, count);
        store.count++;
        assert.equal(notifications, 0);
      }
    };
  } };
}

const advance = (store: Counter) => { store.count++; };
const patchFields = (state: { count: number; other: number }) => { state.count++; state.other++; };
const workloads: Workload[] = [
  { name: "create scoped store", iterations: 10_000, prepare(count) {
    const useCounter = defineCounter();
    let sum = 0;
    return {
      run: () => repeat(count, () => { sum += useCounter.getStore(createStoreScope()).other; }),
      verify: () => assert.equal(sum, count)
    };
  } },
  read("read field", (store) => store.count),
  read("read cached getter", (store) => store.double),
  update("write field", advance),
  update("no-op write", (store) => { store.count = 0; }, () => 0, 0, 1_000_000),
  update("action (2 writes)", (store) => store.advance()),
  update("object patch (2 writes)", (store, index) => store.$patch({ count: index + 1, other: index + 2 })),
  update("callback patch (2 writes)", (store) => store.$patch(patchFields)),
  { name: "reset changed store", iterations: 8_000, prepare(count) {
    const useCounter = defineCounter();
    const stores = Array.from({ length: count }, () => {
      const store = useCounter.getStore(createStoreScope());
      store.advance();
      return store;
    });
    return {
      run: () => { for (const store of stores) store.$reset(); },
      verify: () => assert.ok(stores.every((store) => store.count === 0 && store.other === 1))
    };
  } },
  update("write + notify (1 subscriber)", advance, undefined, 1),
  update("write + notify (100 subscribers)", advance, undefined, 100, 50_000),
  churn(1_000),
  churn(8_000)
];

const warmups = 2;
const samples = 7;

function measure({ name, iterations, prepare }: Workload) {
  const times: number[] = [];
  repeat(warmups + samples, (index) => {
    const { run, verify } = prepare(iterations);
    const start = performance.now();
    run();
    const elapsed = performance.now() - start;
    verify();
    if (index >= warmups) times.push(elapsed);
  });
  times.sort((a, b) => a - b);
  return {
    name, iterations,
    medianMs: times[Math.floor(samples / 2)]!,
    minMs: times[0]!,
    maxMs: times[samples - 1]!
  };
}

const bundle = readFileSync(entry);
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
  warmups, samples, workloads: workloads.map(measure)
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`@susanbdev/state benchmark on ${report.node} (${report.platform}/${report.arch}, ${report.cpu})`);
  console.log(`${warmups} warmups, ${samples} samples per workload | ${report.bundle.gzipBytes} gzip bytes`);
  console.table(report.workloads.map(({ name, iterations, medianMs, minMs, maxMs }) => ({
    operation: name, iterations,
    "median ms": medianMs.toFixed(3), "min ms": minMs.toFixed(3), "max ms": maxMs.toFixed(3),
    "ns/op": (medianMs * 1_000_000 / iterations).toFixed(1)
  })));
}

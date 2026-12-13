import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStoreScope, defineStore } from "@susanbdev/state";

test("creates stores lazily and batches nested actions and patches", () => {
  let initializations = 0;
  let evaluations = 0;
  const useCounter = defineStore("counter", {
    state: () => {
      initializations++;
      return { count: 0, label: "start" };
    },
    getters: {
      double: ({ count }) => {
        evaluations++;
        return count * 2;
      },
      summary(): string {
        return `${this.label}: ${this.double}`;
      }
    },
    actions: {
      add(amount: number) {
        this.count += amount;
      },
      complete() {
        this.add(2);
        this.$patch((state) => { state.label = "done"; });
        return this.summary;
      }
    }
  });

  assert.equal(initializations, 0);
  const counter = useCounter.getStore();
  assert.equal(useCounter.getStore(), counter);
  assert.equal(counter.$id, "counter");
  assert.equal(initializations, 1);
  assert.equal(counter.double, 0);
  assert.equal(counter.double, 0);
  assert.equal(evaluations, 1);

  const snapshots: Readonly<{ count: number; label: string }>[] = [];
  const unsubscribe = counter.$subscribe((state) => snapshots.push(state));
  const complete = counter.complete;
  assert.equal(complete(), "done: 4");
  assert.equal(counter.summary, "done: 4");
  assert.equal(counter.double, 4);
  assert.equal(evaluations, 3, "one draft evaluation and one committed evaluation");
  assert.deepEqual(snapshots, [{ count: 2, label: "done" }]);
  const completed = counter.$state;
  counter.$patch({ count: 2 });
  counter.$patch((state) => {
    state.count++;
    state.count--;
  });
  assert.equal(counter.$state, completed);
  assert.equal(snapshots.length, 1);

  counter.$reset();
  assert.equal(initializations, 2);
  assert.deepEqual(counter.$state, { count: 0, label: "start" });
  assert.deepEqual(completed, { count: 2, label: "done" });
  unsubscribe();
  counter.count = 3;
  assert.equal(snapshots.length, 2);
});

test("notifies remaining subscribers before reporting a listener error", () => {
  const counter = defineStore("reentrant", { state: () => ({ count: 0 }) }).getStore();
  const seen: number[] = [];
  const stop = counter.$subscribe(({ count }) => {
    if (count === 1) {
      counter.count = 2;
      throw new Error("listener error");
    }
  });
  counter.$subscribe(({ count }) => seen.push(count));
  assert.throws(() => { counter.count = 1; }, /listener error/);
  assert.deepEqual(seen, [1, 2]);
  stop();
  counter.count = 3;
  assert.deepEqual(seen, [1, 2, 3]);
});

test("applies subscription changes on the next notification round", () => {
  const counter = defineStore("subscriptions", { state: () => ({ count: 0 }) }).getStore();
  const seen: string[] = [];
  const listener = ({ count }: { count: number }) => seen.push(`duplicate:${count}`);
  const stopFirst = counter.$subscribe(({ count }) => {
    seen.push(`first:${count}`);
    if (count !== 1) return;
    stopDuplicate();
    stopDuplicate();
    counter.$subscribe((state) => seen.push(`added:${state.count}`));
    counter.count = 2;
  });
  const stopDuplicate = counter.$subscribe(listener);
  const stopOther = counter.$subscribe(listener);

  counter.count = 1;
  assert.deepEqual(seen, ["first:1", "duplicate:1", "duplicate:1", "first:2", "duplicate:2", "added:2"]);
  stopFirst();
  stopOther();
  counter.count = 3;
  assert.equal(seen.at(-1), "added:3");
  assert.equal(seen.length, 7);
});

test("commits synchronous writes together and allows async actions", async () => {
  const counter = defineStore("async", {
    state: () => ({ count: 0 }),
    actions: {
      async advance() {
        this.count++;
        this.count++;
        await Promise.resolve();
        this.count++;
        return this.count;
      },
      fail() {
        this.count++;
        throw new Error("action error");
      }
    }
  }).getStore();
  const seen: number[] = [];
  counter.$subscribe(({ count }) => seen.push(count));
  const pending = counter.advance();
  assert.deepEqual(seen, [2]);
  assert.equal(await pending, 3);
  assert.throws(() => counter.fail(), /action error/);
  assert.deepEqual(seen, [2, 3, 4]);
});

test("returns an async patch result and batches its synchronous writes", async () => {
  const counter = defineStore("async-patch", { state: () => ({ count: 0 }) }).getStore();
  const error = new Error("patch failed");
  const seen: number[] = [];
  counter.$subscribe(({ count }) => seen.push(count));

  const pending = counter.$patch(async (state) => {
    state.count++;
    state.count++;
    await Promise.resolve();
    state.count++;
    throw error;
  });
  assert.deepEqual(seen, [2]);
  await assert.rejects(pending, (failure) => failure === error);
  assert.deepEqual(seen, [2, 3]);
  assert.equal(counter.$patch((state) => state.count), 3);
});

test("preserves operation failures when subscribers also fail", async () => {
  const operation = new Error("operation failed");
  const subscriber = new Error("subscriber failed");
  const counter = defineStore("competing-errors", {
    state: () => ({ count: 0 }),
    actions: {
      fail() {
        this.count++;
        throw operation;
      }
    }
  }).getStore();
  const stop = counter.$subscribe(() => { throw subscriber; });
  const seen: number[] = [];
  counter.$subscribe(({ count }) => seen.push(count));
  function includesBoth(error: unknown): boolean {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, operation);
    assert.deepEqual(error.errors, [operation, subscriber]);
    return true;
  }

  assert.throws(() => counter.fail(), includesBoth);
  const pending = counter.$patch(async (state) => {
    state.count++;
    await Promise.resolve();
    throw operation;
  });
  await assert.rejects(pending, includesBoth);
  await assert.rejects(counter.$patch(async (state) => state.count++), (error) => error === subscriber);
  stop();
  counter.count++;
  assert.deepEqual(seen, [1, 2, 3, 4]);
});

test("preserves failures from a thenable action result during subscriber delivery", async () => {
  const operation = new Error("thenable failed");
  const subscriber = new Error("subscriber failed");
  const counter = defineStore("thenable", { state: () => ({ count: 0 }) }).getStore();
  counter.$subscribe(() => { throw subscriber; });

  function includesBoth(error: unknown): boolean {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, operation);
    assert.deepEqual(error.errors, [operation, subscriber]);
    return true;
  }

  assert.throws(() => counter.$patch((state) => {
    state.count++;
    return { get then(): never { throw operation; } };
  }), includesBoth);

  let reads = 0;
  const pending = counter.$patch((state) => {
    state.count++;
    return {
      get then() {
        assert.equal(++reads, 1);
        return (_resolve: unknown, reject: (error: unknown) => void) => reject(operation);
      }
    };
  });
  await assert.rejects(Promise.resolve(pending), includesBoth);
  assert.equal(counter.count, 2);
});

test("reports invalid async callbacks without dropping other subscribers", async () => {
  const invalid = (async () => { throw new Error("async callback failed"); }) as unknown as () => void;
  assert.throws(() => createStoreScope(invalid), /initialization must be synchronous/);

  const counter = defineStore("async-subscriber", { state: () => ({ count: 0 }) }).getStore();
  const stop = counter.$subscribe(invalid);
  const seen: number[] = [];
  counter.$subscribe(({ count }) => seen.push(count));
  assert.throws(() => { counter.count++; }, /subscribers must be synchronous/);
  stop();
  counter.count++;
  assert.deepEqual(seen, [1, 2]);
  await new Promise<void>((resolve) => setImmediate(resolve));
});

test("publishes nested replacements without changing prior snapshots", () => {
  const useCart = defineStore("cart", {
    state: () => ({ line: { quantity: 1 }, items: ["pear"] }),
    getters: { prices: ({ items }) => items.map(() => 5) },
    actions: {
      add(item: string) {
        this.line = { ...this.line, quantity: this.line.quantity + 1 };
        this.items = [...this.items, item];
      }
    }
  });
  const cart = useCart.getStore();
  const initial = cart.$state;
  const initialPrices = cart.prices;
  const seen: (typeof initial)[] = [];
  cart.$subscribe((state) => seen.push(state));

  cart.add("apple");
  assert.deepEqual(cart.$state, { line: { quantity: 2 }, items: ["pear", "apple"] });
  assert.deepEqual(initial, { line: { quantity: 1 }, items: ["pear"] });
  assert.deepEqual(initialPrices, [5]);
  assert.deepEqual(cart.prices, [5, 5]);
  assert.deepEqual(seen, [cart.$state]);

  cart.$patch({ line: cart.line, items: cart.items });
  assert.equal(cart.$state, seen[0]);
  assert.equal(seen.length, 1);
});

test("rejects unknown state fields and duplicate members", () => {
  const store = defineStore("shape", { state: () => ({ count: 0 }) }).getStore();
  assert.throws(() => store.$patch({ count: 1, extra: 1 } as { count: number }), /Unknown state key: extra/);
  assert.equal(store.count, 0);
  assert.throws(() => defineStore("overlap", {
    state: () => ({ count: 0 }),
    actions: { count() {} }
  }).getStore(), /Duplicate store key: count/);
});

test("isolates seeded React server renders with per-request scopes", () => {
  const useCounter = defineStore("ssr", {
    state: () => ({ count: 0 }),
    getters: { double: ({ count }) => count * 2 }
  });
  const first = createStoreScope();
  const second = createStoreScope();
  useCounter.getStore(first).$patch({ count: 4 });
  useCounter.getStore(second).$patch({ count: 5 });

  function Counter({ scope }: { scope: typeof first }) {
    const snapshot = useCounter(undefined, { scope });
    assert.ok(Object.isFrozen(snapshot));
    assert.ok(Object.isFrozen(snapshot.$state));
    return createElement("output", null, snapshot.double);
  }

  assert.equal(renderToString(createElement(Counter, { scope: first })), "<output>8</output>");
  assert.equal(renderToString(createElement(Counter, { scope: second })), "<output>10</output>");
  assert.equal(useCounter.getStore().count, 0);
});

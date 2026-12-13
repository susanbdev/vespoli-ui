import { createElement, useState } from "react";
import { createStoreScope, defineStore, type StoreScope } from "@susanbdev/state";

const useCounter = defineStore("hydration-counter", {
  state: () => ({ count: 0 }),
  actions: { increment() { this.count++; } }
});

function Counter({ label, scope }: { label: string; scope: StoreScope }) {
  const count = useCounter((store) => store.count, { scope });
  const increment = useCounter((store) => store.increment, { scope });
  return createElement("button", { onClick: increment }, `${label}: ${count}`);
}

function createCounterScope(count: number) {
  return createStoreScope((scope) => { useCounter.getStore(scope).$patch({ count }); });
}

export function ScopedCounters() {
  const [first] = useState(() => createCounterScope(2));
  const [second] = useState(() => createCounterScope(9));
  return createElement("section", null,
    createElement(Counter, { label: "First", scope: first }),
    createElement(Counter, { label: "Second", scope: second })
  );
}

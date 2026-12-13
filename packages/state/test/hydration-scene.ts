import { createElement as h, Suspense, useEffect, type ComponentType } from "react";
import { createStoreScope, defineStore } from "@susanbdev/state";
import { createRecordStore } from "@susanbdev/state/records";

export type SceneKind = "core" | "records" | "replace";
type Scene = { advance(): void; useText(): string };
type Boundary = "first" | "second";

export function createHydrationScene(kind: SceneKind): Scene {
  if (kind === "core") {
    const useCounter = defineStore("hydration", { state: () => ({ count: 0 }) });
    const first = createStoreScope((scope) => { useCounter.getStore(scope).$patch({ count: 7 }); });
    const second = createStoreScope((scope) => { useCounter.getStore(scope).$patch({ count: 40 }); });
    return {
      advance() {
        useCounter.getStore(first).count++;
        useCounter.getStore(second).count += 10;
      },
      useText() {
        const left = useCounter((store) => store.count, { scope: first });
        const right = useCounter((store) => store.count, { scope: second });
        return `${left} / ${right}`;
      }
    };
  }

  const records = createRecordStore([{ id: "counter", count: 7 }, { id: "stale", count: 70 }]);
  return {
    advance() {
      const count = records.get("counter")!.count + 1;
      if (kind === "replace") {
        const retained = records.getIds().filter((id) => id.startsWith("row-")).map((id) => records.get(id)!);
        records.replaceMany([{ id: "counter", count }, ...retained, { id: `row-${count}`, count }]);
        return;
      }
      records.removeMany(["stale"]);
      records.upsertMany([{ id: "counter", count }, { id: `row-${count}`, count }]);
    },
    useText() {
      const current = records.useRecord("counter")?.count;
      const removed = records.useRecord("stale")?.count ?? "missing";
      const inserted = records.useRecord("row-8")?.count ?? "missing";
      return `${current} / ${removed} / ${inserted} | ${records.useIds().join(",")}`;
    }
  };
}

export function HydrationOutput({ id, scene }: { id: string; scene: Scene }) {
  return h("output", { id }, scene.useText());
}

export function HydrationScene({ scene, eager, onReady, delayed }: {
  scene: Scene;
  eager: boolean;
  onReady?: () => void;
  delayed?: Record<Boundary, ComponentType>;
}) {
  useEffect(() => { onReady?.(); }, [onReady]);
  function renderBoundary(id: Boundary) {
    const Child = delayed?.[id];
    return h(Suspense, { fallback: h("span", null, "Waiting") },
      Child ? h(Child) : h(HydrationOutput, { id, scene }));
  }
  return h("section", null,
    h("button", { id: "advance", type: "button", onClick: scene.advance }, "Advance stores"),
    eager ? h(HydrationOutput, { id: "eager", scene }) : null,
    renderBoundary("first"),
    renderBoundary("second")
  );
}

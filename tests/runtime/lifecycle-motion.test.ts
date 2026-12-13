import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as esbuild from "esbuild";
import React, { Profiler, StrictMode, createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  createRenderProfiler,
  executeOperation,
  observePaint,
  runMotionLifecycle,
  useMotion,
  useOperation,
  usePaint,
  useRender
} from "@susanbdev/lifecycle";
import type {
  MotionLifecycleEvent,
  OperationLifecycleEvent,
  PaintEvent,
  RenderCommitEvent
} from "@susanbdev/lifecycle";
import {
  allocateTransitionSlot,
  beginAsyncOrigin,
  computeVirtualRange,
  releaseTransitionSlot,
  restoreOriginFocus,
  runMotion,
  settleAsyncOrigin
} from "@susanbdev/ui";
import { createTestRoot } from "../../bench/dom-harness.ts";

describe("checkpoint 3 -- @susanbdev/lifecycle hooks, event semantics, and motion recipes", () => {
  it("imports @susanbdev/lifecycle safely during SSR without browser globals or fabricated paints", () => {
    const events: string[] = [];
    function SsrProbe() {
      usePaint({
        onFirstPaint: () => events.push("fp"),
        onUnavailable: () => events.push("unavail")
      });
      useRender({
        onFirstCommit: () => events.push("commit")
      });
      const { transition } = useMotion({
        onTransitionStart: () => events.push("vt-start")
      });
      const { run } = useOperation(async () => 42, {
        onSuccess: () => events.push("op-ok")
      });
      void transition;
      void run;
      return createElement("section", { className: "ssr-probe" }, "ok");
    }

    const html = renderToString(
      createElement(StrictMode, null, createElement(SsrProbe))
    );
    assert.equal(html, '<section class="ssr-probe">ok</section>');
    assert.deepEqual(events, [], "No lifecycle callbacks may fire during React SSR rendering");
  });

  it("observes native paint entries accurately, reports unavailable when unsupported, and disconnects", () => {
    const unavailableEvents: PaintEvent[] = [];
    const unsupportedSub = observePaint(
      { onUnavailable: (ev) => unavailableEvents.push(ev) },
      { observerFactory: undefined }
    );
    assert.equal(unsupportedSub.supported, false);
    assert.equal(unavailableEvents.length, 1);
    assert.equal(unavailableEvents[0]?.availability, "unavailable");

    let disconnected = false;
    let triggerEntries: ((entries: Array<{ name: string; startTime: number; duration: number }>) => void) | null = null;

    class MockPerformanceObserver {
      static supportedEntryTypes = ["paint"];
      private cb: (list: { getEntries: () => Array<{ name: string; startTime: number; duration: number }> }) => void;
      constructor(cb: any) {
        this.cb = cb;
        triggerEntries = (entries) => this.cb({ getEntries: () => entries });
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
      takeRecords() {
        return [];
      }
    }

    const seen: PaintEvent[] = [];
    const sub = observePaint(
      {
        onFirstPaint: (ev) => seen.push(ev),
        onFirstContentfulPaint: (ev) => seen.push(ev)
      },
      { observerFactory: MockPerformanceObserver as unknown as typeof PerformanceObserver }
    );
    assert.equal(sub.supported, true);

    triggerEntries!([
      { name: "first-paint", startTime: 14.2, duration: 0 },
      { name: "first-contentful-paint", startTime: 18.6, duration: 0 },
      { name: "first-paint", startTime: 14.2, duration: 0 }
    ]);
    assert.equal(seen.length, 2);
    assert.equal(seen[0]?.kind, "first-paint");
    assert.equal(seen[0]?.startTimeMs, 14.2);
    assert.equal(seen[1]?.kind, "first-contentful-paint");

    sub.disconnect();
    assert.equal(disconnected, true);
    triggerEntries!([{ name: "first-contentful-paint", startTime: 25.0, duration: 0 }]);
    assert.equal(seen.length, 2, "Disconnected paint observer must emit no further events");
  });

  it("distinguishes first-commit, commit, rerender, and React Profiler timings", () => {
    const commits: RenderCommitEvent[] = [];
    const profiler = createRenderProfiler("form-panel", {
      onFirstCommit: (ev) => commits.push(ev),
      onCommit: (ev) => commits.push(ev),
      onRerender: (ev) => commits.push(ev)
    });

    profiler.onRender("form-panel", "mount", 0.42, 0.8, 10, 10.5);
    profiler.onRender("form-panel", "update", 0.19, 0.7, 20, 20.2);

    assert.deepEqual(
      commits.map((c) => c.kind),
      ["first-commit", "commit", "commit", "rerender"]
    );
    assert.equal(commits[0]?.profilerAvailable, true);
    assert.equal(commits[0]?.actualDurationMs, 0.42);
    assert.equal(commits[3]?.commitCount, 2);
  });

  it("distinguishes animated, reduced-motion, unsupported, superseded, and async-violation motion outcomes", async () => {
    // 1. Unsupported browser
    let updated = 0;
    const unsupportedEv = await runMotionLifecycle(() => {
      updated += 1;
    }, {}, { doc: {} as Document });
    assert.equal(updated, 1);
    assert.equal(unsupportedEv.outcome, "unsupported");
    assert.equal(unsupportedEv.kind, "transition-cancel");

    // 2. Reduced motion
    const reducedDoc = {
      defaultView: {
        matchMedia: () => ({ matches: true })
      },
      startViewTransition: () => {
        throw new Error("must not call startViewTransition under reduced motion");
      }
    } as unknown as Document;

    const reducedEv = await runMotionLifecycle(() => {
      updated += 1;
    }, {}, { doc: reducedDoc, recipe: "expand" });
    assert.equal(updated, 2);
    assert.equal(reducedEv.outcome, "reduced-motion");
    assert.equal(reducedEv.kind, "transition-end");

    // 3. Animated View Transition + supersession
    let resolveFirstFinish!: () => void;
    let firstSkipped = false;
    let callCount = 0;
    const vtDoc = {
      defaultView: {
        matchMedia: () => ({ matches: false })
      },
      startViewTransition(arg: (() => void) | { update: () => void }) {
        callCount += 1;
        const fn = typeof arg === "function" ? arg : arg.update;
        fn();
        if (callCount === 1) {
          return {
            ready: Promise.resolve(),
            finished: new Promise<void>((res) => {
              resolveFirstFinish = res;
            }),
            skipTransition() {
              firstSkipped = true;
              resolveFirstFinish();
            }
          };
        }
        return {
          ready: Promise.resolve(),
          finished: Promise.resolve()
        };
      }
    } as unknown as Document;

    const log1: MotionLifecycleEvent[] = [];
    const p1 = runMotionLifecycle(
      () => {},
      {
        onTransitionStart: (e) => log1.push(e),
        onTransitionReady: (e) => log1.push(e),
        onTransitionCancel: (e) => log1.push(e),
        onTransitionEnd: (e) => log1.push(e)
      },
      { doc: vtDoc, recipe: "morph" }
    );

    const p2 = runMotionLifecycle(() => {}, {}, { doc: vtDoc, recipe: "resolve" });
    const [ev1, ev2] = await Promise.all([p1, p2]);
    assert.equal(firstSkipped, true);
    assert.equal(ev1.outcome, "superseded");
    assert.equal(ev2.outcome, "animated");

    // 4. Rejects async network promise returned inside View Transition update callback
    const badAsyncEv = await runMotionLifecycle(
      () => Promise.resolve("illegal-async-callback"),
      {},
      { doc: vtDoc }
    );
    assert.equal(badAsyncEv.outcome, "failed");
    assert.equal(badAsyncEv.reason, "async-update-callback-prohibited");
  });

  it("enforces single terminal notification, callback error isolation, cancellation, and concurrency in executeOperation", async () => {
    const events: Array<OperationLifecycleEvent<unknown, unknown>> = [];

    // 1. Observer throwing inside onSuccess must NOT reclassify a successful operation
    const okHandle = executeOperation(
      async () => "payload-ok",
      {
        onLoadingStart: (e) => events.push(e),
        onSuccess: (e) => {
          events.push(e);
          throw new Error("observer-bug");
        },
        onError: (e) => events.push(e),
        onLoadingEnd: (e) => events.push(e)
      }
    );

    const val = await okHandle.promise;
    assert.equal(val, "payload-ok");
    assert.deepEqual(
      events.map((e) => e.kind),
      ["loading-start", "success", "loading-end"]
    );

    // 2. Explicit cancellation delivers exactly one terminal cancel + loading-end
    const cancelEvents: string[] = [];
    const slowHandle = executeOperation(
      ({ signal }) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
      {
        onLoadingStart: (e) => cancelEvents.push(e.kind),
        onCancel: (e) => cancelEvents.push(`${e.kind}:${e.reason}`),
        onError: (e) => cancelEvents.push(e.kind),
        onSuccess: (e) => cancelEvents.push(e.kind),
        onLoadingEnd: (e) => cancelEvents.push(e.kind)
      }
    );

    slowHandle.cancel("user-cancelled");
    slowHandle.cancel("duplicate-cancel");
    await assert.rejects(slowHandle.promise, /aborted|cancelled/i);
    assert.deepEqual(cancelEvents, [
      "loading-start",
      "cancel:user-cancelled",
      "loading-end"
    ]);
  });

  it("operates slot allocation, async origin helpers, focus restoration, and computeVirtualRange", async () => {
    const root = createTestRoot();
    const doc = root.document as unknown as Document;
    const elA = root.document.createElement("div") as unknown as HTMLElement;
    const elB = root.document.createElement("div") as unknown as HTMLElement;

    const elC = root.document.createElement("div") as unknown as HTMLElement;

    const slotA = allocateTransitionSlot(doc, elA);
    const slotB = allocateTransitionSlot(doc, elB);
    assert.equal(slotA?.slot, 0);
    assert.equal(slotB?.slot, 1);
    assert.equal(elA.getAttribute("data-vui-vt"), "slot-0");
    assert.equal(elB.getAttribute("data-vui-vt"), "slot-1");

    releaseTransitionSlot(doc, elA, slotA);
    assert.equal(elA.getAttribute("data-vui-vt"), null);
    const reused = allocateTransitionSlot(doc, elC);
    assert.equal(reused?.slot, 0);
    releaseTransitionSlot(doc, elA, slotA);
    assert.equal(elC.getAttribute("data-vui-vt"), "slot-0");
    const renewed = allocateTransitionSlot(doc, elC);
    assert.equal(renewed?.slot, 0);
    const next = allocateTransitionSlot(doc, elA);
    assert.equal(next?.slot, 2);
    releaseTransitionSlot(doc, elC, reused);
    assert.equal(elC.getAttribute("data-vui-vt"), "slot-0");
    releaseTransitionSlot(doc, elC, renewed);
    releaseTransitionSlot(doc, elA, next);
    releaseTransitionSlot(doc, elB, slotB);

    let step = "idle";
    await beginAsyncOrigin(() => {
      step = "pending";
    }, { doc });
    assert.equal(step, "pending");
    await settleAsyncOrigin("resolve", () => {
      step = "resolved";
    }, { doc });
    assert.equal(step, "resolved");
    await runMotion("continuity", () => {
      step = "page-2";
    }, { doc });
    assert.equal(step, "page-2");

    let focused = false;
    const fallbackBtn = {
      focus() {
        focused = true;
      }
    } as unknown as HTMLElement;
    assert.equal(restoreOriginFocus(doc, fallbackBtn), true);
    assert.equal(focused, true);

    const vRange = computeVirtualRange(3600, 360, 36, 10_000, 4);
    assert.equal(vRange.startIndex, 96);
    assert.equal(vRange.endIndex, 114);
    assert.deepEqual(vRange.topSpacerBits, [5, 6]); // 32 + 64 = 96 rows
  });

  it("proves zero @susanbdev/lifecycle overhead in uninstrumented core @susanbdev/ui bundles", async () => {
    const bundle = await esbuild.build({
      stdin: {
        contents: `
          import { Form, Fieldset, Legend, Field, Label, Input, Button } from "@susanbdev/ui";
          export { Form, Fieldset, Legend, Field, Label, Input, Button };
        `,
        resolveDir: process.cwd(),
        sourcefile: "uninstrumented-core.tsx",
        loader: "tsx"
      },
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      external: ["react", "react/jsx-runtime"]
    });
    const code = bundle.outputFiles[0]?.text ?? "";
    assert.ok(!code.includes("PerformanceObserver"), "Core UI must not install PerformanceObserver");
    assert.ok(!code.includes("transition-ready"), "Core UI must not bundle @susanbdev/lifecycle");
    assert.ok(!code.includes("loading-start"), "Core UI must not bundle operation observers");
  });
});

void React;
void Profiler;

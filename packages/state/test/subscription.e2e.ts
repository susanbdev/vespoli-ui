import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

type SubscriptionPage = Window & {
  observations: {
    getters: number;
    transientReads: number;
    transientMounts: number;
    transientCleanups: number;
    commits: Record<string, number>;
    suspended?: boolean;
    resume?: () => void;
  };
};

test("keeps StrictMode subscriptions current through a transition and repeated remounts", async () => {
  const { outputFiles: [bundle] } = await build({
    stdin: {
      contents: `
        import { createElement as h, lazy, StrictMode, Suspense, startTransition,
          useEffect, useLayoutEffect, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { defineStore } from "@susanbdev/state";

        const observations = window.observations = {
          getters: 0, transientReads: 0, transientMounts: 0, transientCleanups: 0, commits: {}
        };
        const useCounter = defineStore("lifecycle", {
          state: () => ({ count: 1, label: "initial" }),
          getters: { doubled(state) { observations.getters++; return state.count * 2; } }
        });
        const store = useCounter.getStore();
        const selectValue = (state) => state.doubled;
        const selectTransient = (state) => {
          observations.transientReads++;
          return state.doubled;
        };

        function Counter({ id }) {
          const value = useCounter(id === "transient" ? selectTransient : selectValue);
          useLayoutEffect(() => { observations.commits[id] = (observations.commits[id] ?? 0) + 1; });
          useEffect(() => {
            if (id === "transient") {
              observations.transientMounts++;
              return () => { observations.transientCleanups++; };
            }
          }, [id]);
          return h("output", { id }, value);
        }

        function Label() {
          return h("output", { id: "label" }, useCounter((state) => state.label));
        }

        const Detail = lazy(() => new Promise((resolve) => {
          observations.suspended = true;
          observations.resume = () => resolve({ default: () => h(Counter, { id: "detail" }) });
        }));
        function App() {
          const [showDetail, setShowDetail] = useState(false);
          const [showTransient, setShowTransient] = useState(false);
          return h("section", null,
            h(Counter, { id: "live" }),
            h(Label),
            h(Suspense, { fallback: h("span", null, "Waiting") },
              showDetail ? h(Detail) : h(Counter, { id: "base" })),
            showTransient ? h(Counter, { id: "transient" }) : null,
            h("button", { onClick: () => { store.label = "renamed"; } }, "Rename"),
            h("button", { onClick: () => { store.count++; } }, "Increment"),
            h("button", { onClick: () => startTransition(() => setShowDetail(true)) }, "Reveal detail"),
            h("button", { onClick: () => setShowTransient((shown) => !shown) }, "Toggle transient")
          );
        }
        createRoot(document.querySelector("main")).render(h(StrictMode, null, h(App)));
      `,
      resolveDir: import.meta.dirname
    },
    bundle: true,
    format: "iife",
    define: { "process.env.NODE_ENV": '"development"' },
    write: false
  });
  assert.ok(bundle);
  const executablePath = [
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
    "/usr/bin/chromium-browser", chromium.executablePath()
  ].find(existsSync);
  assert.ok(executablePath, "Chromium is required for the subscription lifecycle test");

  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.setContent("<main></main>");
    await page.addScriptTag({ content: bundle.text });

    async function expectText(id: string, value: string) {
      await page.waitForFunction(({ id, value }) => document.getElementById(id)?.textContent === value, { id, value });
    }
    function readObservations() {
      return page.evaluate(() => {
        const { getters, commits, transientReads, transientMounts, transientCleanups } = (window as SubscriptionPage).observations;
        return { getters, commits, transientReads, transientMounts, transientCleanups };
      });
    }
    const control = (name: string) => page.getByRole("button", { name, exact: true });

    await expectText("base", "2");
    const mounted = await readObservations();
    assert.equal(mounted.getters, 1);
    await control("Rename").click();
    await expectText("label", "renamed");
    const renamed = await readObservations();
    assert.equal(renamed.getters, 2);
    assert.deepEqual(renamed.commits, mounted.commits);

    await control("Reveal detail").click();
    await page.waitForFunction(() => (window as SubscriptionPage).observations.suspended);
    assert.equal(await page.locator("#base").textContent(), "2");
    await control("Increment").click();
    await expectText("live", "4");
    await page.evaluate(() => (window as SubscriptionPage).observations.resume?.());
    await expectText("detail", "4");

    for (let count = 2; count <= 4; count++) {
      await control("Toggle transient").click();
      await expectText("transient", String(count * 2));
      await control("Toggle transient").click();
      await page.locator("#transient").waitFor({ state: "detached" });
      const unmounted = await readObservations();
      await control("Increment").click();
      await expectText("live", String((count + 1) * 2));
      await expectText("detail", String((count + 1) * 2));
      assert.equal((await readObservations()).transientReads, unmounted.transientReads);
    }
    const final = await readObservations();
    assert.ok(final.transientMounts >= 6, "StrictMode should replay each transient mount");
    assert.equal(final.transientCleanups, final.transientMounts);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

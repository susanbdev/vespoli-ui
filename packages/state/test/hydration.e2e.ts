import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { createElement as h, Suspense } from "react";
import { renderToString } from "react-dom/server";
import { build } from "esbuild";
import { chromium } from "playwright";

type HydrationPage = Window & {
  hydration: {
    eager: Element;
    deferred: Element;
    ready?: boolean;
    resume?: () => void;
    errors: string[];
  };
};

const scenarios = [
  {
    name: "a seeded scoped store",
    initial: "7",
    updated: "8",
    resumed: "8",
    final: "9",
    setup: `
      const useCounter = defineStore("hydration", { state: () => ({ count: 0 }) });
      const scope = createStoreScope();
      const counter = useCounter.getStore(scope);
      counter.$patch({ count: 7 });
      const useView = () => useCounter((snapshot) => snapshot.count, { scope });
      function advance() { counter.count++; }
    `
  },
  {
    name: "record and membership snapshots",
    initial: "7 / counter,stale",
    updated: "8 / counter,row-8",
    resumed: "missing / counter,row-8",
    final: "missing / counter,row-8,row-9",
    setup: `
      const records = createRecordStore([{ id: "counter", count: 7 }, { id: "stale", count: 7 }]);
      function useView(deferred) {
        const count = records.useRecord(deferred ? "stale" : "counter")?.count ?? "missing";
        return count + " / " + records.useIds().join(",");
      }
      function advance() {
        const count = records.get("counter").count + 1;
        records.removeMany(["stale"]);
        records.upsertMany([{ id: "counter", count }, { id: "row-" + count, count: 0 }]);
      }
    `
  }
];

test("preserves server DOM when a store changes before a Suspense boundary hydrates", async (suite) => {
  const executablePath = [
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
    "/usr/bin/chromium-browser", chromium.executablePath()
  ].find(existsSync);
  assert.ok(executablePath, "Chromium is required for the delayed hydration test");

  const browser = await chromium.launch({ executablePath });
  try {
    for (const { name, initial, updated, resumed, final, setup } of scenarios) {
      await suite.test(name, async () => {
        const html = renderToString(h("section", null,
          h("button", { id: "advance", type: "button" }, initial),
          h(Suspense, { fallback: h("span", null, "Waiting") },
            h("output", { id: "deferred" }, initial))
        ));
        const { outputFiles: [bundle] } = await build({
          stdin: {
            contents: `
              import { createElement as h, lazy, Suspense, useEffect } from "react";
              import { hydrateRoot } from "react-dom/client";
              import { createStoreScope, defineStore } from "@vespoli/state";
              import { createRecordStore } from "@vespoli/state/records";

              const host = document.querySelector("main");
              const status = window.hydration = {
                eager: host.querySelector("#advance"),
                deferred: host.querySelector("#deferred"),
                errors: []
              };
              ${setup}
              function Eager() {
                const value = useView(false);
                useEffect(() => { status.ready = true; }, []);
                return h("button", { id: "advance", type: "button", onClick: advance }, value);
              }
              function Deferred() {
                return h("output", { id: "deferred" }, useView(true));
              }
              const Delayed = lazy(() => new Promise((resolve) => {
                status.resume = () => resolve({ default: Deferred });
              }));
              hydrateRoot(host, h("section", null, h(Eager),
                h(Suspense, { fallback: h("span", null, "Waiting") }, h(Delayed))), {
                onRecoverableError(error) { status.errors.push(error.message); }
              });
            `,
            resolveDir: import.meta.dirname
          },
          bundle: true,
          format: "iife",
          define: { "process.env.NODE_ENV": '"production"' },
          write: false
        });
        assert.ok(bundle);
        const page = await browser.newPage();
        try {
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          await page.setContent(`<main>${html}</main>`);
          await page.addScriptTag({ content: bundle.text });
          await page.waitForFunction(() => {
            const { ready, resume } = (window as HydrationPage).hydration;
            return Boolean(ready && resume);
          });
          await page.getByRole("button", { name: initial, exact: true }).click();
          await page.getByRole("button", { name: updated, exact: true }).waitFor();
          assert.equal(await page.locator("#deferred").textContent(), initial);
          await page.evaluate(() => (window as HydrationPage).hydration.resume?.());
          await page.waitForFunction((value) => document.querySelector("#deferred")?.textContent === value, resumed);
          assert.deepEqual(await page.evaluate(() => {
            const { eager, deferred, errors } = (window as HydrationPage).hydration;
            return {
              eager: eager === document.querySelector("#advance"),
              deferred: deferred === document.querySelector("#deferred"),
              errors
            };
          }), { eager: true, deferred: true, errors: [] });
          await page.getByRole("button", { name: updated, exact: true }).click();
          await page.waitForFunction((value) => document.querySelector("#deferred")?.textContent === value, final);
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      });
    }
  } finally {
    await browser.close();
  }
});

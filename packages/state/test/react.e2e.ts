import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";
import { ScopedCounters } from "./scopes.ts";

async function runBrowser(contents: string, html: string, verify: (page: Page) => Promise<void>) {
  const { outputFiles: [bundle] } = await build({
    stdin: {
      contents,
      resolveDir: import.meta.dirname
    },
    bundle: true,
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false
  });
  assert.ok(bundle);
  const executablePath = [
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
    "/usr/bin/chromium-browser", chromium.executablePath()
  ].find(existsSync);
  assert.ok(executablePath, "Chromium is required for the React subscription test");

  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent(html);
    await page.addScriptTag({ content: bundle.text });
    await verify(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

test("React selectors skip unrelated writes and follow changed props", async () => {
  await runBrowser(`
        import { createElement as h, useLayoutEffect, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { defineStore } from "@susanbdev/state";

        const useCounter = defineStore("counter", {
          state: () => ({ count: 1, label: "start" }),
          actions: { increment() { this.count++; } }
        });
        const counter = useCounter.getStore();
        window.commits = { count: 0, scaled: 0, selection: 0 };

        function Count() {
          const count = useCounter((store) => store.count);
          useLayoutEffect(() => { window.commits.count++; });
          return h("output", { id: "count" }, count);
        }

        function Scaled({ factor }) {
          const value = useCounter((store) => ({ total: store.count * factor }), {
            equal: (left, right) => left.total === right.total
          });
          useLayoutEffect(() => { window.commits.scaled++; });
          useLayoutEffect(() => { window.commits.selection++; }, [value]);
          return h("output", { id: "scaled" }, value.total);
        }

        function Label() {
          return h("output", { id: "label" }, useCounter().label);
        }

        function App() {
          const [factor, setFactor] = useState(2);
          const [render, setRender] = useState(0);
          return h("section", null,
            h(Count), h(Scaled, { factor }), h(Label),
            h("output", { id: "render" }, render),
            h("button", { onClick: () => { counter.label = "changed"; } }, "Rename"),
            h("button", { onClick: counter.increment }, "Increment"),
            h("button", { onClick: () => setRender(render + 1) }, "Rerender"),
            h("button", { onClick: () => setFactor(3) }, "Scale")
          );
        }

        createRoot(document.querySelector("main")).render(h(App));
      `, "<main></main>", async (page) => {

    async function expectOutput(id: string, value: string): Promise<void> {
      await page.waitForFunction(([key, text]) => document.getElementById(key!)?.textContent === text, [id, value]);
    }
    function readCommits() {
      return page.evaluate(() => (window as unknown as {
        commits: { count: number; scaled: number; selection: number };
      }).commits);
    }

    await expectOutput("scaled", "2");
    assert.deepEqual(await readCommits(), { count: 1, scaled: 1, selection: 1 });
    await page.getByRole("button", { name: "Rename" }).click();
    await expectOutput("label", "changed");
    assert.deepEqual(await readCommits(), { count: 1, scaled: 1, selection: 1 });

    await page.getByRole("button", { name: "Increment" }).click();
    await expectOutput("scaled", "4");
    await expectOutput("count", "2");
    assert.deepEqual(await readCommits(), { count: 2, scaled: 2, selection: 2 });

    await page.getByRole("button", { name: "Rerender" }).click();
    await expectOutput("render", "1");
    assert.deepEqual(await readCommits(), { count: 3, scaled: 3, selection: 2 });

    await page.getByRole("button", { name: "Scale" }).click();
    await expectOutput("scaled", "6");
    assert.deepEqual(await readCommits(), { count: 4, scaled: 4, selection: 3 });
  });
});

test("hydrates scoped counters and keeps their updates isolated", async () => {
  const html = renderToString(createElement(ScopedCounters));
  await runBrowser(`
    import { createElement } from "react";
    import { hydrateRoot } from "react-dom/client";
    import { ScopedCounters } from "./scopes.ts";

    const host = document.querySelector("main");
    window.firstServerButton = host.querySelector("button");
    hydrateRoot(host, createElement(ScopedCounters), {
      onRecoverableError(error) { window.hydrationError = error.message; }
    });
  `, `<main>${html}</main>`, async (page) => {
    await page.getByRole("button", { name: "First: 2", exact: true }).click();
    await page.getByRole("button", { name: "First: 3", exact: true }).waitFor();
    await page.getByRole("button", { name: "Second: 9", exact: true }).click();
    await page.getByRole("button", { name: "Second: 10", exact: true }).waitFor();
    await page.getByRole("button", { name: "First: 3", exact: true }).waitFor();

    const hydration = await page.evaluate(() => {
      const { firstServerButton, hydrationError } = window as Window & {
        firstServerButton?: Element;
        hydrationError?: string;
      };
      return { reused: firstServerButton === document.querySelector("main button"), hydrationError };
    });
    assert.deepEqual(hydration, { reused: true, hydrationError: undefined });
  });
});

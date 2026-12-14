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

test("setup store with grouped state, auto-sorted list(), and O(1) per-ID subscriptions skips unrelated renders", async () => {
  await runBrowser(`
    import { createElement as h, useLayoutEffect } from "react";
    import { createRoot } from "react-dom/client";
    import { defineStore, derived, list, state } from "@susanbdev/state";

    const useMembers = defineStore("e2e-members", () => {
      const ui = state({ filter: "all", loading: false });
      const members = list(
        [
          { id: "m2", name: "Lin", zip: "94107" },
          { id: "m1", name: "Ada", zip: "10001" },
          { id: "m3", name: "Zoe", zip: "30301" }
        ],
        { sort: (a, b) => a.name.localeCompare(b.name) }
      );
      const memberCount = derived(() => members.value.length);

      function saveMember(saved) {
        members.upsert(saved);
      }
      function updateMember(id, fields) {
        members.update(id, fields);
      }
      function setFilter(next) {
        ui.value.filter = next;
      }

      return { ...ui, members, memberCount, saveMember, updateMember, setFilter };
    });

    window.commits = { order: 0, count: 0, m1: 0, m2: 0, m3: 0, actionsOnly: 0 };

    function CountBadge() {
      const { memberCount } = useMembers();
      useLayoutEffect(() => { window.commits.count++; });
      return h("output", { id: "count" }, memberCount);
    }

    function MemberRow({ id }) {
      const member = useMembers((s) => s.members.byId(id));
      useLayoutEffect(() => {
        if (id in window.commits) window.commits[id]++;
      });
      return h("li", { id: "row-" + id }, member ? member.name + " (" + member.zip + ")" : "missing");
    }

    function OrderList() {
      const ids = useMembers((s) => s.members.ids);
      useLayoutEffect(() => { window.commits.order++; });
      return h("ul", { id: "order-list", "data-order": ids.join(",") },
        ids.map((id) => h(MemberRow, { key: id, id }))
      );
    }

    function ActionControls() {
      const { saveMember, updateMember, setFilter } = useMembers();
      useLayoutEffect(() => { window.commits.actionsOnly++; });
      return h("div", null,
        h("button", { onClick: () => setFilter("active") }, "Change Filter"),
        h("button", { onClick: () => saveMember({ id: "m2", name: "Lin", zip: "98101" }) }, "Update M2 In Place"),
        h("button", { onClick: () => saveMember({ id: "m4", name: "Ben", zip: "02138" }) }, "Insert Ben Sorted"),
        h("button", { onClick: () => updateMember("m3", { name: "Aaron" }) }, "Move Zoe To Top")
      );
    }

    createRoot(document.querySelector("main")).render(
      h("div", null, h(CountBadge), h(OrderList), h(ActionControls))
    );
  `, "<main></main>", async (page) => {
    async function expectText(id: string, expected: string) {
      await page.waitForFunction(([elId, text]) => document.getElementById(elId!)?.textContent === text, [id, expected]);
    }
    function readCommits() {
      return page.evaluate(() => (window as unknown as {
        commits: { order: number; count: number; m1: number; m2: number; m3: number; actionsOnly: number };
      }).commits);
    }

    await expectText("count", "3");
    await expectText("row-m1", "Ada (10001)");
    await expectText("row-m2", "Lin (94107)");
    await expectText("row-m3", "Zoe (30301)");
    assert.equal(await page.locator("#order-list").getAttribute("data-order"), "m1,m2,m3");
    const base = await readCommits();

    // 1. Unrelated spread state field write -> 0 renders across list, rows, count, AND actions-only component
    await page.getByRole("button", { name: "Change Filter" }).click();
    await page.waitForTimeout(50);
    assert.deepEqual(await readCommits(), base, "unrelated state field must cause 0 re-renders");

    // 2. In-place upsert on m2 -> ONLY row-m2 re-renders! m1, m3, order list, count, and controls stay at 0 extra renders
    await page.getByRole("button", { name: "Update M2 In Place" }).click();
    await expectText("row-m2", "Lin (98101)");
    const afterInPlace = await readCommits();
    assert.equal(afterInPlace.m2, base.m2 + 1, "m2 row must re-render once");
    assert.equal(afterInPlace.m1, base.m1, "m1 row must NOT re-render");
    assert.equal(afterInPlace.m3, base.m3, "m3 row must NOT re-render");
    assert.equal(afterInPlace.order, base.order, "OrderList must NOT re-render on in-place item edit");
    assert.equal(afterInPlace.count, base.count, "CountBadge must NOT re-render when length unchanged");
    assert.equal(afterInPlace.actionsOnly, base.actionsOnly, "ActionControls must NOT re-render");

    // 3. Sorted insert of new item "Ben" -> inserts right between Ada (m1) and Lin (m2)
    await page.getByRole("button", { name: "Insert Ben Sorted" }).click();
    await expectText("count", "4");
    await expectText("row-m4", "Ben (02138)");
    assert.equal(await page.locator("#order-list").getAttribute("data-order"), "m1,m4,m2,m3");

    // 4. Updating sort key on Zoe -> "Aaron" moves m3 cleanly to index 0
    await page.getByRole("button", { name: "Move Zoe To Top" }).click();
    await expectText("row-m3", "Aaron (30301)");
    assert.equal(await page.locator("#order-list").getAttribute("data-order"), "m3,m1,m4,m2");
    assert.equal((await readCommits()).actionsOnly, base.actionsOnly, "actions-only component never re-renders");
  });
});

test("Round 2 E2E regressions: list SSR hydration seed, auto-tracked prop toggle after skipped render, and conditional byId selector upgrade", async () => {
  await runBrowser(`
    import { createElement as h, useState } from "react";
    import { createRoot, hydrateRoot } from "react-dom/client";
    import { createStoreScope, defineStore, derived, list, state } from "@susanbdev/state";

    // Finding #1 & #2c: list() SSR seed preservation across pre-hydration client write
    const useHydrateList = defineStore("hydrate-list", () => {
      const items = list([{ id: "m1", name: "Initial" }]);
      const total = derived(() => items.length);
      function upsert(item) { items.upsert(item); }
      return { items, total, upsert };
    });
    const seedScope = createStoreScope((sc) => {
      useHydrateList.getStore(sc).upsert({ id: "m1", name: "SeedName" });
    });
    // Mutate client store AFTER seed capture, BEFORE hydrateRoot
    useHydrateList.getStore(seedScope).upsert({ id: "m1", name: "ClientName" });
    useHydrateList.getStore(seedScope).upsert({ id: "m2", name: "Extra" });

    window.hydrationError = null;
    function HydratedList() {
      const item = useHydrateList((s) => s.items.byId("m1"), { scope: seedScope });
      const { total } = useHydrateList(undefined, { scope: seedScope });
      return h("div", null, h("span", { id: "h-name" }, item?.name ?? "none"), h("span", { id: "h-total" }, total));
    }
    hydrateRoot(document.getElementById("ssr"), h(HydratedList), {
      onRecoverableError(err) { window.hydrationError = String(err); }
    });

    // Finding #3: auto-tracked destructuring skipped render + prop toggle reading previously unread key
    const useToggle = defineStore("toggle-store", () => {
      const pair = state({ a: 1, b: 1 });
      function setB(v) { pair.value.b = v; }
      return { ...pair, setB };
    });

    // Finding #4: conditional short-circuit selector s.members.byId("m1")?.name ?? s.members.byId("m2")?.name
    const useFallback = defineStore("fallback-list", () => {
      const members = list([
        { id: "m1", name: "Same" },
        { id: "m2", name: "Same" }
      ]);
      function remove(id) { members.remove(id); }
      function upsert(item) { members.upsert(item); }
      return { members, remove, upsert };
    });

    function ToggleView() {
      const [showB, setShowB] = useState(false);
      const s = useToggle();
      return h("div", null,
        h("output", { id: "toggle-out" }, showB ? "b=" + s.b : "a=" + s.a),
        h("button", { onClick: () => s.setB(42) }, "Set B"),
        h("button", { onClick: () => setShowB(true) }, "Show B")
      );
    }

    function FallbackView() {
      const label = useFallback((s) => s.members.byId("m1")?.name ?? s.members.byId("m2")?.name ?? "none");
      const { remove, upsert } = useFallback();
      return h("div", null,
        h("output", { id: "fallback-out" }, label),
        h("button", { onClick: () => remove("m1") }, "Remove M1"),
        h("button", { onClick: () => upsert({ id: "m2", name: "UPDATED_M2" }) }, "Update M2")
      );
    }

    createRoot(document.getElementById("app")).render(h("div", null, h(ToggleView), h(FallbackView)));
  `, '<div id="ssr"><div><span id="h-name">SeedName</span><span id="h-total">1</span></div></div><div id="app"></div>', async (page) => {
    async function expectText(id: string, expected: string) {
      await page.waitForFunction(([elId, text]) => document.getElementById(elId!)?.textContent === text, [id, expected]);
    }

    // Hydrated cleanly without recoverable hydration errors, then caught up to live ClientName + 2
    await expectText("h-name", "ClientName");
    await expectText("h-total", "2");
    assert.equal(await page.evaluate(() => (window as unknown as { hydrationError: string | null }).hydrationError), null);

    // Finding #3: setB(42) skipped render while showB=false; Show B must render fresh b=42
    await expectText("toggle-out", "a=1");
    await page.getByRole("button", { name: "Set B" }).click();
    await page.waitForTimeout(40);
    await page.getByRole("button", { name: "Show B" }).click();
    await expectText("toggle-out", "b=42");

    // Finding #4: Remove M1 (value stays "Same"), then Update M2 MUST render UPDATED_M2
    await expectText("fallback-out", "Same");
    await page.getByRole("button", { name: "Remove M1" }).click();
    await page.waitForTimeout(40);
    await page.getByRole("button", { name: "Update M2" }).click();
    await expectText("fallback-out", "UPDATED_M2");
  });
});

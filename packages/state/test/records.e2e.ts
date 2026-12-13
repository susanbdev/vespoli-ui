import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

test("sparse batches commit only changed row and membership subscribers across 10,000 records", async () => {
  const { outputFiles: [bundle] } = await build({
    stdin: {
      contents: `
        import { createElement as h, useLayoutEffect, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { createRecordStore } from "@susanbdev/state/records";

        const store = createRecordStore(Array.from({ length: 10_000 }, (_, id) => ({ id, value: id })));
        window.recordCommits = { 10: 0, 11: 0, ids: 0 };

        function Row({ id }) {
          const row = store.useRecord(id);
          useLayoutEffect(() => { window.recordCommits[id]++; });
          return h("output", null, \`Row \${id}: \${row?.value ?? "missing"}\`);
        }

        function Membership() {
          const ids = store.useIds();
          useLayoutEffect(() => { window.recordCommits.ids++; });
          return h("output", null, \`Total: \${ids.length}\`);
        }

        function Controls() {
          const [status, setStatus] = useState("Ready");
          function replace() {
            const sparse = Array.from({ length: 63 }, (_, i) => ({ id: 9_000 + i, value: 0 }));
            store.upsertMany([{ id: 10, value: -1 }, ...sparse, { id: 10, value: 200 }, store.get(11)]);
          }
          function repeat() {
            store.upsertMany([store.get(10), store.get(11)]);
            store.removeMany([-1, -2]);
            setStatus("No-op completed");
          }
          function reorder() {
            store.replaceMany([...store.getIds()].reverse().map(store.get));
            setStatus("Reordered");
          }
          function refresh() {
            const kept = store.get(11);
            store.replaceMany([kept, { id: 12, value: 500 }]);
            store.replaceMany([kept, store.get(12)]);
            setStatus("Refreshed");
          }
          return h("div", null,
            h("button", { onClick: replace }, "Replace 64 records"),
            h("button", { onClick: repeat }, "Repeat same records"),
            h("button", { onClick: () => store.removeMany([10, 10]) }, "Remove record 10"),
            h("button", { onClick: () => store.upsertMany([{ id: 10, value: 300 }]) }, "Restore record 10"),
            h("button", { onClick: reorder }, "Reverse order"),
            h("button", { onClick: refresh }, "Refresh records"),
            h("output", null, status));
        }

        createRoot(document.querySelector("main")).render(h("section", null,
          h(Row, { id: 10 }), h(Row, { id: 11 }), h(Membership), h(Controls)));
      `,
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
  assert.ok(executablePath, "Chromium is required for the record store browser test");

  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent("<main></main>");
    await page.addScriptTag({ content: bundle.text });

    function readCommits() {
      return page.evaluate(() => (window as Window & { recordCommits: Record<string, number> }).recordCommits);
    }

    await page.getByText("Total: 10000", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 1, 11: 1, ids: 1 });

    await page.getByRole("button", { name: "Replace 64 records" }).click();
    await page.getByText("Row 10: 200", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 2, 11: 1, ids: 1 });

    await page.getByRole("button", { name: "Repeat same records" }).click();
    await page.getByText("No-op completed", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 2, 11: 1, ids: 1 });

    await page.getByRole("button", { name: "Remove record 10" }).click();
    await page.getByText("Row 10: missing", { exact: true }).waitFor();
    await page.getByText("Total: 9999", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 3, 11: 1, ids: 2 });

    await page.getByRole("button", { name: "Restore record 10" }).click();
    await page.getByText("Row 10: 300", { exact: true }).waitFor();
    await page.getByText("Total: 10000", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 4, 11: 1, ids: 3 });

    await page.getByRole("button", { name: "Reverse order" }).click();
    await page.getByText("Reordered", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 4, 11: 1, ids: 4 });

    await page.getByRole("button", { name: "Refresh records" }).click();
    await page.getByText("Total: 2", { exact: true }).waitFor();
    await page.getByText("Row 10: missing", { exact: true }).waitFor();
    assert.deepEqual(await readCommits(), { 10: 5, 11: 1, ids: 5 });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

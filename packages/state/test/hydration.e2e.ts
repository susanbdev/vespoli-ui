import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";
import { createHydrationScene, HydrationScene, type SceneKind } from "./hydration-scene.ts";

type HydrationPage = Window & {
  hydration: {
    nodes: Record<string, Element>;
    ready?: boolean;
    resume: Record<string, () => void>;
    errors: string[];
  };
};

const values = {
  core: ["7 / 40", "8 / 50", "9 / 60", "10 / 70"],
  records: [
    "7 / 70 / missing | counter,stale",
    "8 / missing / 8 | counter,row-8",
    "9 / missing / 8 | counter,row-8,row-9",
    "10 / missing / 8 | counter,row-8,row-9,row-10"
  ]
} as const;

async function runHydration(page: Page, kind: SceneKind, eager: boolean): Promise<void> {
  const [initial, updated, secondUpdate, final] = values[kind === "replace" ? "records" : kind];
  const html = renderToString(h(HydrationScene, { scene: createHydrationScene(kind), eager }));
  const { outputFiles: [bundle] } = await build({
    stdin: {
      contents: `
        import { createElement as h, lazy } from "react";
        import { hydrateRoot } from "react-dom/client";
        import { createHydrationScene, HydrationOutput, HydrationScene } from "./hydration-scene.ts";

        const eager = ${eager};
        const scene = createHydrationScene(${JSON.stringify(kind)});
        const host = document.querySelector("main");
        const status = window.hydration = {
          nodes: Object.fromEntries(["advance", "first", "second"].map((id) => [id, host.querySelector("#" + id)])),
          resume: {},
          errors: []
        };
        function delay(id) {
          return lazy(() => new Promise((resolve) => {
            status.resume[id] = () => resolve({ default: () => h(HydrationOutput, { id, scene }) });
          }));
        }
        if (!eager) scene.advance();
        hydrateRoot(host, h(HydrationScene, {
          scene, eager,
          onReady() { status.ready = true; },
          delayed: { first: delay("first"), second: delay("second") }
        }), {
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
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.setContent(`<main>${html}</main>`);
  await page.addScriptTag({ content: bundle.text });
  await page.waitForFunction(() => {
    const { ready, resume } = (window as HydrationPage).hydration;
    return Boolean(ready && resume.first && resume.second);
  });

  const advance = page.getByRole("button", { name: "Advance stores", exact: true });
  async function expectText(id: string, value: string) {
    await page.waitForFunction(({ id, value }) => document.getElementById(id)?.textContent === value, { id, value });
  }
  async function resume(id: "first" | "second") {
    await page.evaluate((id) => (window as HydrationPage).hydration.resume[id]?.(), id);
  }

  if (eager) {
    await advance.click();
    await expectText("eager", updated);
  }
  assert.equal(await page.locator("#first").textContent(), initial);
  assert.equal(await page.locator("#second").textContent(), initial);
  await resume("first");
  await expectText("first", updated);
  await advance.click();
  await expectText("first", secondUpdate);
  assert.equal(await page.locator("#second").textContent(), initial);
  await resume("second");
  await expectText("second", secondUpdate);
  await advance.click();
  await expectText("first", final);
  await expectText("second", final);

  assert.deepEqual(await page.evaluate(() => {
    const { nodes, errors } = (window as HydrationPage).hydration;
    const reused = Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, node === document.getElementById(id)]));
    return { reused, errors };
  }), { reused: { advance: true, first: true, second: true }, errors: [] });
  assert.deepEqual(pageErrors, []);
}

test("preserves seeded SSR DOM across delayed Suspense boundaries", async (suite) => {
  const executablePath = [
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
    "/usr/bin/chromium-browser", chromium.executablePath()
  ].find(existsSync);
  assert.ok(executablePath, "Chromium is required for the delayed hydration test");

  const browser = await chromium.launch({ executablePath });
  try {
    for (const kind of ["core", "records", "replace"] as const) {
      for (const eager of [true, false]) {
        await suite.test(`${kind}, ${eager ? "eager and delayed" : "delayed only"}`, async () => {
          const page = await browser.newPage();
          try {
            await runHydration(page, kind, eager);
          } finally {
            await page.close();
          }
        });
      }
    }
  } finally {
    await browser.close();
  }
});

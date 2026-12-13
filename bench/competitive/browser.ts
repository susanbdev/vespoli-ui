import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";

export interface ServiceFixture {
  id: string;
  entry: string;
  html: string;
  css: string;
}

async function compileClient(entry: string, resolveDir: string) {
  const contents = `
    import { useLayoutEffect, useState } from "react";
    import { hydrateRoot } from "react-dom/client";
    ${entry}
    const main = document.querySelector("main");
    const first = main.querySelector("button");
    let start;
    function Services() {
      const [active, setActive] = useState(0);
      useLayoutEffect(() => {
        const elapsed = performance.now() - start;
        if (first !== main.querySelector("button")) throw Error("Server markup replaced");
        if (!active) window.hydration = elapsed;
        else window.update = elapsed;
      }, [active]);
      return renderWorkload(id => {
        start = performance.now();
        setActive(id);
      }, active);
    }
    start = performance.now();
    hydrateRoot(main, <Services />, { onRecoverableError(error) { throw error; } });
  `;
  const result = await build({
    stdin: { contents, resolveDir, loader: "tsx" }, format: "esm", platform: "browser",
    bundle: true, write: false, minify: true, target: "es2022", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' }
  });
  return result.outputFiles[0]!.text;
}

export async function measureBrowser(fixtures: ServiceFixture[], resolveDir: string) {
  const executablePath = ["/usr/bin/google-chrome", "/usr/bin/chromium", chromium.executablePath()].find(existsSync);
  const browser = await chromium.launch({ executablePath });
  const results = fixtures.map(({ id }) => ({ id, hydration: [] as number[], update: [] as number[], paint: [] as number[] }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const origin = "http://127.0.0.1";
    const files = new Map<string, { contentType: string; body: string }>();
    for (const { id, html, css, entry } of fixtures) {
      files.set(origin + "/" + id + "/", {
        contentType: "text/html", body: '<!doctype html><link rel="stylesheet" href="control.css"><main>' +
          html + '</main><script type="module" src="app.js"></script>'
      });
      files.set(origin + "/" + id + "/control.css", { contentType: "text/css", body: css });
      files.set(origin + "/" + id + "/app.js", { contentType: "text/javascript", body: await compileClient(entry, resolveDir) });
    }
    await page.route("**/*", route => {
      const file = files.get(route.request().url());
      return file ? route.fulfill(file) : route.abort();
    });
    // Each trial navigates a fresh document. Rotate the starting library so
    // each spends five measured rounds in each position.
    assert.equal(results.length, 4);
    for (let round = 0; round < 24; round++) {
      for (let offset = 0; offset < results.length; offset++) {
        const sample = results[(offset + round) % results.length]!;
        await page.goto(origin + "/" + sample.id + "/");
        await page.waitForFunction(() => typeof window.hydration === "number" &&
          performance.getEntriesByName("first-contentful-paint").length > 0, null, { timeout: 10000 });
        const buttons = page.locator("tbody button");
        assert.equal(await buttons.count(), 200);
        assert.equal(await buttons.first().textContent(), "paused");
        await buttons.first().click({ timeout: 5000 });
        await page.waitForFunction(() => typeof window.update === "number", null, { timeout: 5000 });
        assert.equal(await buttons.first().textContent(), "active");
        assert.equal(await buttons.nth(3).textContent(), "paused");
        assert.deepEqual(errors, []);
        if (round < 4) continue;
        const [hydration, update, paint] = await page.evaluate(() =>
          [window.hydration, window.update, performance.getEntriesByName("first-contentful-paint")[0].startTime]);
        sample.hydration.push(hydration);
        sample.update.push(update);
        sample.paint.push(paint);
      }
    }
    return { chromium: browser.version(), results };
  } finally {
    await browser.close();
  }
}

declare global {
  interface Window { hydration: number; update: number }
}

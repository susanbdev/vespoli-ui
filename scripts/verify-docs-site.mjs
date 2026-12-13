import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { chromium } from "playwright";
import { verifyZoom, verifyLighthouse } from "../tests/browser/quality/site.mjs";
import { checkedPath } from "../packages/docs/src/benchmarks/io.mjs";

const media = new Map([
  ["html", "text/html; charset=utf-8"], ["css", "text/css"], ["woff2", "font/woff2"], ["png", "image/png"],
  ["txt", "text/plain"], ["md", "text/plain"], ["tsx", "text/plain"], ["mjs", "text/javascript"], ["js", "text/javascript"], ["json", "application/json"]
]);

async function auditAccessibility() {
  const result = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] });
  return result.violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)]);
}

export async function verifySite(directory) {
  const files = new Map(readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory()).map((entry) => {
      const path = relative(directory, join(entry.parentPath, entry.name));
      return [`/${path}`, readFileSync(checkedPath(directory, path, "file"))];
    }));
  const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"));
  const axePath = "/__vui_test__/axe.js";
  const server = createServer((request, response) => {
    const path = new URL(request.url, "http://localhost").pathname.replace(/\/$/, "/index.html");
    const content = path === axePath ? axe : files.get(path);
    response.writeHead(content ? 200 : 404, {
      "Content-Type": media.get(path.split(".").at(-1)) ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff"
    }).end(content);
  });
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  let browser;
  try {
    const executablePath = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
      "/usr/bin/chromium-browser", chromium.executablePath()].find(existsSync);
    assert.ok(executablePath, "Chromium is required to validate the static documentation.");
    browser = await chromium.launch({ executablePath });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, reducedMotion: "reduce" });
    let errors = [];
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push("Unexpected outbound request");
      return route.abort();
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    const routes = [...files.keys()].filter((path) => path.endsWith(".html"));
    for (const path of routes) {
      errors = [];
      const response = await page.goto(origin + path);
      assert.ok(response?.ok(), path);
      if (path === "/index.html") {
        await page.waitForURL(origin + "/docs/", { waitUntil: "load" });
        continue;
      }
      const result = await page.evaluate(() => ({
        unsafe: Boolean(document.querySelector("object, embed, iframe, base, [style], script:not([src])")) ||
          Array.from(document.querySelectorAll("*")).some((element) =>
            element.getAttributeNames().some((name) => name.startsWith("on"))),
        missingRoute: Boolean(document.querySelector('a:not([href]), a[href=""]')),
        headingCount: document.querySelectorAll("main h1").length,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
        links: Array.from(document.querySelectorAll("a[href], script[src], link[href], img[src]"),
          (element) => [element.href || element.src, element.tagName]),
        ids: Array.from(document.querySelectorAll("[id]"), (element) => element.id)
      }));
      assert.equal(result.unsafe, false, path);
      assert.equal(result.missingRoute, false, "Link without a destination in " + path);
      assert.equal(result.headingCount, 1, path);
      assert.equal(result.overflow, false, `Horizontal page overflow: ${path}`);
      assert.equal(new Set(result.ids).size, result.ids.length, `Duplicate IDs: ${path}`);
      assert.ok(result.csp?.includes("default-src 'none'") && result.csp.includes("style-src 'self'") &&
        !result.csp.includes("unsafe-"), path);
      for (const [href, tag] of result.links) {
        const url = new URL(href);
        assert.ok(url.origin === origin || (tag === "A" && url.protocol === "https:"), `Unsafe URL in ${path}`);
        if (url.origin !== origin) continue;
        assert.ok(files.has(url.pathname.replace(/\/$/, "/index.html")), `Broken link in ${path}: ${url.pathname}`);
        if (url.pathname === path && url.hash) assert.ok(result.ids.includes(decodeURIComponent(url.hash.slice(1))), path);
      }
      if (!path.startsWith("/docs/reference/") || path === "/docs/reference/Button.html") {
        await page.addScriptTag({ url: origin + axePath });
        const violations = await page.evaluate(auditAccessibility);
        assert.deepEqual(violations, [], `Accessibility violations: ${path}`);
        await page.emulateMedia({ forcedColors: "active" });
        assert.equal(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), true, path);
        const forcedColorsViolations = await page.evaluate(auditAccessibility);
        assert.deepEqual(forcedColorsViolations, [], `Forced-colors accessibility violations: ${path}`);
        await page.emulateMedia({ forcedColors: null });
      }
      assert.deepEqual(errors, [], path);
    }
    const [worker] = await Promise.all([
      page.waitForEvent("worker"),
      page.goto(origin + "/docs/cookbook/telemetry-canvas/")
    ]);
    assert.equal(new URL(worker.url()).pathname, "/docs/cookbook/canvas-worker.mjs");
    await page.goto(origin + "/docs/cookbook/operations-dashboard/");
    assert.equal(await page.locator("#dashboard-table tbody tr:visible").count(), 3);
    await page.locator("#dashboard-next").click();
    assert.equal(await page.locator("#dashboard-status").textContent(), "Showing 4-6 of 6");
    await page.locator("#dashboard-filter").fill("missing");
    assert.equal(await page.locator("#dashboard-status").textContent(), "No matching deployments.");
    await page.locator("#dashboard-filter").fill("search");
    assert.equal(await page.locator("#dashboard-table tbody tr:visible").count(), 1);
    await page.goto(origin + "/docs/cookbook/account-settings-form/");
    await page.locator("#account-email").fill("invalid");
    assert.equal(await page.locator("#account-email").evaluate((field) => field.checkValidity()), false);
    await page.locator("#account-email").fill("operator@example.test");
    await page.locator("#account-consent").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    assert.match(await page.locator("#account-status").textContent(), /sharing enabled/);
    for (const reducedMotion of ["reduce", "no-preference"]) {
      await page.emulateMedia({ reducedMotion });
      await page.goto(origin + "/docs/");
      await page.getByRole("navigation", { name: "Documentation" }).getByRole("link", { name: "Benchmarks" }).click();
      await page.waitForURL(origin + "/docs/benchmarks/", { waitUntil: "load" });
      assert.equal(page.url(), origin + "/docs/benchmarks/");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Download the retained results and browser samples" }).click()
      ]);
      assert.equal(download.suggestedFilename(), "qualification.json");
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      assert.ok(Buffer.concat(chunks).equals(files.get("/docs/benchmarks/qualification.json")));
      await page.locator("#framework-query").fill("vui-no-matching-implementation");
      assert.match(await page.locator("#framework-count").textContent(), /^0 of [0-9]+ implementations$/);
      assert.deepEqual(errors, [], "Benchmark navigation with motion preference " + reducedMotion);
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/docs/", "/docs/ui/", "/docs/components/", "/docs/state/", "/docs/router/", "/docs/compiler/", "/docs/foundations/", "/docs/cookbook/", "/docs/benchmarks/", "/docs/architecture/"]) {
      await page.goto(origin + path);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, path);
    }
    assert.deepEqual(errors, []);
    console.log(`Static site validated in Chromium: ${routes.length} HTML routes.`);
    await verifyZoom(executablePath, origin, routes);
    if (process.env.VUI_LIGHTHOUSE === "1") await verifyLighthouse(executablePath, origin, routes);
  } finally {
    try {
      await browser?.close();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

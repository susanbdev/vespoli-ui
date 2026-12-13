import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:net";
import { chromium } from "playwright";

export async function verifyZoom(executablePath, origin, routes) {
  const profile = mkdtempSync(join(process.cwd(), "target/zoom-"));
  let context;
  try {
    mkdirSync(join(profile, "Default"));
    // Chromium stores one logarithmic zoom level per profile partition.
    writeFileSync(join(profile, "Default/Preferences"), JSON.stringify({
      partition: { default_zoom_level: { x: Math.log(2) / Math.log(1.2) } }
    }));
    context = await chromium.launchPersistentContext(profile, {
      executablePath, viewport: null, args: ["--window-size=640,900"]
    });
    const page = context.pages()[0];
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    for (const route of routes) {
      const response = await page.goto(origin + route);
      assert.ok(response?.ok(), route);
      if (route === "/index.html") await page.waitForURL(origin + "/docs/", { waitUntil: "load" });
      const result = await page.evaluate(async () => {
        await document.fonts.ready;
        return [outerWidth, innerWidth, devicePixelRatio, document.documentElement.scrollWidth];
      });
      assert.deepEqual(result, [640, 320, 2, 320], "Check actual 200% zoom and reflow " + route);
    }
    assert.deepEqual(errors, []);
    console.log(routes.length, "routes passed 200% browser zoom at 320 CSS pixels");
  } finally {
    await context?.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

export async function verifyLighthouse(executablePath, origin, routes) {
  const { default: lighthouse } = await import("lighthouse");
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  const browser = await chromium.launch({ executablePath, args: ["--remote-debugging-port=" + port] });
  try {
    const sample = routes.filter(route => route.startsWith("/docs/cookbook/") ||
      ["/docs/index.html", "/docs/benchmarks/index.html", "/docs/reference/Button.html"].includes(route));
    assert.ok(sample.length >= 11);
    for (const route of sample) {
      const { lhr } = await lighthouse(origin + route, {
        port, hostname: "127.0.0.1", onlyCategories: ["accessibility"], logLevel: "error",
        throttlingMethod: "provided", maxWaitForLoad: 30000
      });
      assert.equal(lhr.runtimeError, undefined, route);
      assert.equal(lhr.finalDisplayedUrl, origin + route);
      const failures = lhr.categories.accessibility.auditRefs.filter(ref => lhr.audits[ref.id].score === 0);
      assert.equal(lhr.categories.accessibility.score, 1, route + " " + failures.map(ref => ref.id).join(", "));
      console.log("Lighthouse", lhr.lighthouseVersion, "accessibility 100", route);
    }
  } finally {
    await browser.close();
  }
}

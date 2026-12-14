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

const AUDITED_REFERENCE_ROUTES = new Set([
  "/docs/reference/Button.html",
  "/docs/reference/Input.html",
  "/docs/reference/Dialog.html",
  "/docs/reference/Table.html",
  "/docs/reference/FacetList.html",
  "/docs/reference/Heading.html",
  "/docs/reference/CanvasStage.html",
  "/docs/reference/Tabs.html",
  "/docs/reference/Alert.html",
  "/docs/reference/Card.html",
  "/docs/reference/Avatar.html",
  "/docs/reference/ListItem.html",
  "/docs/reference/Form.html",
  "/docs/reference/MultiSelect.html"
]);

const FORBIDDEN_CSP_TOKENS = new Set(["*", "http:", "https:", "data:", "blob:", "ws:", "wss:"]);
const SELF_ONLY_DIRECTIVES = new Set(["script-src", "worker-src", "style-src", "font-src", "img-src", "connect-src", "frame-src"]);
const NONE_ONLY_DIRECTIVES = new Set(["default-src", "base-uri", "form-action"]);

function assertStrictCsp(csp, routePath) {
  assert.ok(typeof csp === "string" && csp.trim().length > 0, `Missing CSP meta tag in ${routePath}`);
  const directives = new Map();
  for (const rawPart of csp.split(";")) {
    const part = rawPart.trim();
    if (!part) continue;
    const tokens = part.split(/\s+/);
    const name = tokens[0].toLowerCase();
    const values = tokens.slice(1);
    assert.ok(!directives.has(name), `Duplicate CSP directive ${name} in ${routePath}`);
    for (const token of values) {
      const lower = token.toLowerCase();
      assert.ok(!lower.includes("unsafe-"), `Forbidden unsafe CSP token ${token} in ${routePath}`);
      assert.ok(!FORBIDDEN_CSP_TOKENS.has(lower), `Forbidden wildcard/scheme CSP token ${token} in ${routePath}`);
    }
    directives.set(name, values);
  }
  assert.deepEqual(directives.get("default-src"), ["'none'"], `Strict default-src 'none' required in ${routePath}`);
  assert.deepEqual(directives.get("style-src"), ["'self'"], `Strict style-src 'self' required in ${routePath}`);
  assert.deepEqual(directives.get("base-uri"), ["'none'"], `Strict base-uri 'none' required in ${routePath}`);
  for (const [name, values] of directives.entries()) {
    if (SELF_ONLY_DIRECTIVES.has(name)) {
      assert.deepEqual(values, ["'self'"], `Directive ${name} must be strictly 'self' in ${routePath}`);
    } else if (NONE_ONLY_DIRECTIVES.has(name)) {
      assert.deepEqual(values, ["'none'"], `Directive ${name} must be strictly 'none' in ${routePath}`);
    } else {
      assert.fail(`Unexpected CSP directive ${name} in ${routePath}`);
    }
  }
}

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
  const executablePath = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
    "/usr/bin/chromium-browser", chromium.executablePath()].find(existsSync);
  assert.ok(executablePath, "Chromium is required to validate the static documentation.");
  let browser;
  try {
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
    const idsByRoute = new Map();
    const pendingFragments = [];
    for (const path of routes) {
      errors = [];
      const response = await page.goto(origin + path);
      assert.ok(response?.ok(), path);
      if (path === "/index.html") {
        await page.waitForURL(origin + "/docs/", { waitUntil: "load" });
        assert.deepEqual(errors, [], path);
        continue;
      }
      const result = await page.evaluate(() => ({
        unsafe: Boolean(document.querySelector("object, embed, iframe, base, svg, [style], script:not([src]), meta[http-equiv='refresh']")) ||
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
      idsByRoute.set(path, new Set(result.ids));
      assertStrictCsp(result.csp, path);
      for (const [href, tag] of result.links) {
        const url = new URL(href);
        assert.ok(url.origin === origin || (tag === "A" && url.protocol === "https:"), `Unsafe URL in ${path}`);
        if (url.origin !== origin) continue;
        const normalizedTarget = url.pathname.replace(/\/$/, "/index.html");
        assert.ok(files.has(normalizedTarget), `Broken link in ${path}: ${url.pathname}`);
        if (url.hash) {
          let decoded = "";
          try {
            decoded = decodeURIComponent(url.hash.slice(1));
          } catch {
            assert.fail(`Malformed hash encoding in ${path}: ${url.hash}`);
          }
          pendingFragments.push([path, normalizedTarget, decoded]);
        }
      }
      if (!path.startsWith("/docs/reference/") || AUDITED_REFERENCE_ROUTES.has(path)) {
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

    // Validate all same-page AND cross-page #fragment anchors across the entire site
    for (const [sourcePath, targetPath, fragment] of pendingFragments) {
      const targetIds = idsByRoute.get(targetPath);
      if (targetIds) {
        assert.ok(targetIds.has(fragment), `Broken fragment #${fragment} from ${sourcePath} -> ${targetPath}`);
      }
    }

    // Validate every href in /docs/search-index.json resolves to an emitted file
    const searchIndexRaw = files.get("/docs/search-index.json");
    assert.ok(searchIndexRaw, "Missing /docs/search-index.json");
    const searchEntries = JSON.parse(searchIndexRaw.toString("utf8"));
    assert.ok(Array.isArray(searchEntries) && searchEntries.length > 100, "Search index must cover all docs routes.");
    for (const entry of searchEntries) {
      const resolved = new URL(entry.href, origin + "/docs/").pathname.replace(/\/$/, "/index.html");
      assert.ok(files.has(resolved), `Broken search-index.json href: ${entry.href} -> ${resolved}`);
    }

    errors = [];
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

    // Verify new ecosystem interactive flows (Cmd+K search, mobile drawer, Light surface axe, UI catalog, Reference knobs, Debounced Cookbook, Live Race Arena)
    await page.goto(origin + "/docs/");
    await page.locator("#docs-drawer-toggle").click();
    assert.equal(await page.locator(".docs-shell").getAttribute("data-drawer-open"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".docs-shell").getAttribute("data-drawer-open"), "false");

    await page.locator("#docs-search-trigger").click();
    await page.locator("#docs-search-input").fill("Button");
    await page.waitForFunction(() => document.querySelectorAll('#docs-search-results [role="option"]').length > 0);
    await page.keyboard.press("ArrowDown");
    assert.ok(await page.locator("#docs-search-input").getAttribute("aria-activedescendant"));
    await page.keyboard.press("Escape");

    // Verify syntax highlighting spans, copy buttons, and updated Pinia state docs
    await page.goto(origin + "/docs/");
    assert.ok(await page.locator(".docs-code-card .tok-kw").count() > 0, "Overview code panels must render syntax-highlighted keywords");
    assert.ok(await page.locator(".docs-code-card .tok-str").count() > 0, "Overview code panels must render syntax-highlighted strings");
    assert.ok(await page.locator('.docs-code-card button[data-copy-text]').count() > 0, "Overview code panels must include Copy buttons");

    await page.goto(origin + "/docs/state/store-definition/");
    assert.ok(await page.locator(".docs-code-card .tok-kw").count() > 0, "State docs code panels must render syntax-highlighted keywords");
    assert.ok(await page.locator(".docs-code-card .tok-fn").count() > 0, "State docs code panels must render syntax-highlighted functions");
    const stateDefText = (await page.locator("main").textContent()) ?? "";
    assert.equal(stateDefText.includes("Replace nested arrays"), false, "Legacy nested-array workaround alert must be removed");
    assert.equal(stateDefText.includes("Nested & binary ownership"), false, "Legacy nested ownership heading must be removed");

    // Verify Light surface mode passes axe-core WCAG 2.2 AA across key routes
    for (const lightRoute of ["/docs/", "/docs/ui/", "/docs/state/store-definition/", "/docs/reference/Button.html", "/docs/cookbook/state-reactive-store/", "/docs/benchmarks/"]) {
      await page.goto(origin + lightRoute);
      if ((await page.locator(".docs-shell").getAttribute("data-theme")) !== "light") {
        await page.locator("#docs-surface-toggle").click();
      }
      assert.equal(await page.locator(".docs-shell").getAttribute("data-theme"), "light", lightRoute);
      await page.evaluate(() => Promise.all(
        document.getAnimations()
          .filter((anim) => anim.effect?.getComputedTiming?.().iterations !== Infinity)
          .map((anim) => anim.finished.catch(() => {}))
      ));
      await page.addScriptTag({ url: origin + axePath });
      const lightViolations = await page.evaluate(auditAccessibility);
      assert.deepEqual(lightViolations, [], `Light surface accessibility violations: ${lightRoute}`);
    }
    await page.locator("#docs-surface-toggle").click();
    assert.equal(await page.locator(".docs-shell").getAttribute("data-theme"), "dark");

    await page.goto(origin + "/docs/ui/");
    assert.equal(await page.locator(".docs-comp-card").count(), 104);
    await page.locator('.docs-cat-chip[data-category="overlays"]').click();
    assert.equal(await page.locator(".docs-comp-card:visible").count(), 4);

    await page.goto(origin + "/docs/reference/Button.html");
    await page.locator('input[name="knob-variant"][value="danger"]').check();
    await page.locator("#knob-compact").check();
    const btnCls = await page.locator("#ref-live-target button").getAttribute("class");
    assert.ok(btnCls?.includes("vui-button--variant-danger") && btnCls?.includes("vui-button--compact"));

    // Verify SSR preview preservation and delegating/attribute knob fidelity (Round 4 regressions)
    await page.goto(origin + "/docs/reference/Badge.html");
    const badgeCls = await page.locator("#ref-live-target .vui-badge").getAttribute("class");
    assert.ok(badgeCls?.includes("vui-badge--tone-success"), "Badge SSR tone-success should not be clobbered on load");
    assert.ok((await page.locator("#ref-state-readout").textContent() || "").includes("0 B runtime"));

    await page.goto(origin + "/docs/reference/IconButton.html");
    await page.locator('input[name="knob-variant"][value="danger"]').check();
    const iconBtnCls = await page.locator("#ref-live-target button").getAttribute("class");
    assert.ok(iconBtnCls?.includes("vui-button--variant-danger"), "IconButton must emit delegated vui-button--variant-danger");

    await page.goto(origin + "/docs/reference/Tooltip.html");
    assert.equal(await page.locator("#knob-open").isChecked(), true, "Tooltip open knob should hydrate true");
    await page.locator("#knob-open").uncheck();
    assert.equal(await page.locator("#ref-live-target .vui-tooltip").isHidden(), true, "Unchecking Tooltip open should hide tooltip");

    await page.goto(origin + "/docs/cookbook/state-reactive-store/");
    assert.equal(await page.locator("#pg-compact").isChecked(), true, "Compact recipe must hydrate #pg-compact checked");
    assert.ok(await page.locator("#cookbook-editor-code .tok-kw").count() > 0, "Inline editor must render syntax-highlighted keywords");
    assert.ok(await page.locator("#cookbook-editor-code .tok-type").count() > 0, "Inline editor must render syntax-highlighted JSX/TS types");
    assert.ok(await page.locator("#cookbook-editor-code .tok-attr").count() > 0, "Inline editor must render syntax-highlighted JSX attributes");
    assert.ok(await page.locator("#cookbook-editor-code .tok-str").count() > 0, "Inline editor must render syntax-highlighted strings");

    // Verify no line wrapping + horizontal scroll synchronization + zero page overflow
    const scrollCheck = await page.evaluate(() => {
      const ed = document.querySelector("#cookbook-editor");
      const hl = document.querySelector("#cookbook-editor-highlight");
      ed.scrollLeft = 40;
      ed.dispatchEvent(new Event("scroll"));
      return {
        whiteSpace: getComputedStyle(ed).whiteSpace,
        hlWhiteSpace: getComputedStyle(hl).whiteSpace,
        canScrollX: ed.scrollWidth > ed.clientWidth,
        syncedLeft: ed.scrollLeft > 0 && hl.scrollLeft === ed.scrollLeft,
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    });
    assert.equal(scrollCheck.whiteSpace, "pre", "Editor textarea must not wrap overflow lines");
    assert.equal(scrollCheck.hlWhiteSpace, "pre", "Editor highlight layer must not wrap overflow lines");
    assert.equal(scrollCheck.canScrollX, true, "Editor must horizontally scroll long lines");
    assert.equal(scrollCheck.syncedLeft, true, "Highlight backdrop must sync scrollLeft with editor");
    assert.equal(scrollCheck.pageOverflow, false, "Horizontal scrolling editor must not overflow page viewport");

    // Verify Tab inserts 4 spaces and Shift+Tab outdents them cleanly
    const editorLoc = page.locator("#cookbook-editor");
    const srcVal = await editorLoc.inputValue();
    await editorLoc.focus();
    await page.evaluate(() => {
      const ed = document.querySelector("#cookbook-editor");
      ed.setSelectionRange(0, 0);
    });
    await page.keyboard.press("Tab");
    assert.equal((await editorLoc.inputValue()).startsWith("    "), true, "Tab press must insert 4 spaces");
    await page.keyboard.press("Shift+Tab");
    assert.equal(await editorLoc.inputValue(), srcVal, "Shift+Tab must outdent 4 spaces");

    // Verify autocomplete opens on JSX tag prefix and Tab accepts the active suggestion
    await editorLoc.fill("<But");
    await page.evaluate(() => {
      const ed = document.querySelector("#cookbook-editor");
      ed.setSelectionRange(4, 4);
      ed.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(await page.locator("#cookbook-autocomplete").isVisible(), true, "Autocomplete should open for <But");
    await page.keyboard.press("Tab");
    assert.equal(await editorLoc.inputValue(), "<Button", "Tab must accept active autocomplete suggestion");
    assert.equal(await page.locator("#cookbook-autocomplete").isHidden(), true, "Autocomplete should close after accept");
    assert.equal(await page.evaluate(() => Boolean(document.querySelector("[style]"))), false, "Inline code editor must never inject inline style attributes");

    // Restore edited variant test and verify 1.3s debounced recompile
    await editorLoc.fill(srcVal.replace('variant="primary"', 'variant="danger"'));
    assert.equal(await page.locator("#editor-sync-status").textContent(), "Syncing preview...");
    await page.waitForFunction(() => document.querySelector("#editor-sync-status")?.textContent === "Live", null, { timeout: 5000 });

    await page.goto(origin + "/docs/cookbook/operations-dashboard/");
    const dashBackBefore = await page.locator("#dashboard-back").getAttribute("class");
    await page.locator("#pg-mutate-state").click();
    assert.equal(await page.locator("#dashboard-back").getAttribute("class"), dashBackBefore, "#dashboard-back classes must not be mutated by playground state updates");

    for (const reducedMotion of ["reduce", "no-preference"]) {
      errors = [];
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
      if (reducedMotion === "no-preference") {
        await page.locator('tr[data-metric-row="ui-button-gzip"] button[data-test-live]').click();
        await page.waitForFunction(() => (document.querySelector("#race-arena-status")?.textContent || "").startsWith("Race complete"), null, { timeout: 10000 });
        assert.equal(await page.locator('#race-lanes-host iframe[sandbox="allow-scripts allow-same-origin"]').count(), 4);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "360px overflow with Race Arena open");
        await page.locator("#race-close-btn").click();
      }
      assert.deepEqual(errors, [], "Benchmark navigation with motion preference " + reducedMotion);
    }

    errors = [];
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["/docs/", "/docs/ui/", "/docs/components/", "/docs/state/", "/docs/router/", "/docs/compiler/", "/docs/foundations/", "/docs/cookbook/", "/docs/benchmarks/", "/docs/architecture/"]) {
      await page.goto(origin + path);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, path);
    }

    // Exercise multiple Live Race Arena targets on desktop (verifying real paint completion and valid Select/State/Compiler lanes)
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(origin + "/docs/benchmarks/");
    await page.locator("#bench-hero-race-btn").click();
    await page.waitForFunction(() => (document.querySelector("#race-arena-status")?.textContent || "").startsWith("Race complete"), null, { timeout: 10000 });
    for (const target of ["select", "state", "compiler"]) {
      await page.locator("#race-target").selectOption(target);
      await page.locator("#race-run-btn").click();
      await page.waitForFunction(() => (document.querySelector("#race-arena-status")?.textContent || "").startsWith("Race complete"), null, { timeout: 12000 });
      const laneTimes = await page.locator("#race-lanes-host .bench-lane-time").allTextContents();
      assert.equal(laneTimes.length, 4, `Expected 4 lanes for target ${target}`);
      assert.ok(laneTimes.every((t) => t.includes("paint ") && !t.includes("paused")), `Expected real rAF paint on desktop for ${target}: ${laneTimes.join("; ")}`);
    }

    // Cold link with mismatched metric for selected tab + bogus scale canonicalizes cleanly in standby
    await page.goto(origin + "/docs/benchmarks/?tab=compiler&race=button&scale=bogus&metric=state-core-gzip", { waitUntil: "load" });
    await page.waitForFunction(() => new URL(location.href).search === "?tab=compiler&race=button&scale=1000", null, { timeout: 5000 });
    assert.equal(await page.locator("#bench-panel-compiler").evaluate((el) => el.hidden), false);
    assert.equal(await page.locator("#bench-race-arena").evaluate((el) => el.hidden), false);
    assert.equal(await page.locator("#race-lanes-host iframe").count(), 0);

    // Cold link with metric belonging to another tab switches to that tab, canonicalizes URL, stays in standby, and runs cleanly
    await page.goto(origin + "/docs/benchmarks/?tab=compiler&race=button&scale=bogus&metric=ui-button-gzip", { waitUntil: "load" });
    await page.waitForFunction(() => new URL(location.href).search === "?race=button&scale=1000&metric=ui-button-gzip", null, { timeout: 5000 });
    assert.equal(await page.locator("#bench-panel-ui").evaluate((el) => el.hidden), false);
    assert.equal(await page.locator("#bench-tab-ui").getAttribute("aria-selected"), "true");
    assert.equal(await page.locator("#race-lanes-host iframe").count(), 0);
    await page.locator("#race-run-btn").click();
    await page.waitForFunction(() => (document.querySelector("#race-arena-status")?.textContent || "").startsWith("Race complete"), null, { timeout: 12000 });
    assert.equal(await page.locator('#race-lanes-host iframe[sandbox="allow-scripts allow-same-origin"]').count(), 4);

    // Toggling surface theme updates both html and body data-theme inside all 4 live swim-lane iframes
    await page.locator("#docs-surface-toggle").click();
    await page.waitForFunction(() => {
      const frames = Array.from(document.querySelectorAll("#race-lanes-host iframe"));
      return frames.length === 4 && frames.every((f) => f.contentDocument?.documentElement?.dataset?.theme === "light" && f.contentDocument?.body?.dataset?.theme === "light");
    }, null, { timeout: 5000 });
    await page.locator("#docs-surface-toggle").click();
    await page.waitForFunction(() => {
      const frames = Array.from(document.querySelectorAll("#race-lanes-host iframe"));
      return frames.length === 4 && frames.every((f) => f.contentDocument?.documentElement?.dataset?.theme === "dark" && f.contentDocument?.body?.dataset?.theme === "dark");
    }, null, { timeout: 5000 });

    // Changing URL hash while a race is complete preserves all 4 iframes without restarting
    await page.evaluate(() => {
      const frames = Array.from(document.querySelectorAll("#race-lanes-host iframe"));
      frames.forEach((f, idx) => { f.dataset.preserveIdx = String(idx); });
      location.hash = "#qualification";
    });
    await page.waitForTimeout(100);
    const preserved = await page.evaluate(() => {
      const frames = Array.from(document.querySelectorAll("#race-lanes-host iframe"));
      const status = document.querySelector("#race-arena-status")?.textContent || "";
      return status.startsWith("Race complete") && frames.length === 4 && frames.every((f, idx) => f.dataset.preserveIdx === String(idx));
    });
    assert.equal(preserved, true, "Setting #qualification hash should preserve completed race iframes");

    // UI catalog filter and category selection sync to URL and persist across hard reload
    await page.goto(origin + "/docs/ui/", { waitUntil: "load" });
    await page.locator('.docs-cat-chip[data-category="forms"]').click();
    await page.locator("#catalog-filter").fill("in");
    await page.waitForFunction(() => new URL(location.href).search === "?cat=forms&q=in", null, { timeout: 5000 });
    const formsFilteredCount = await page.locator(".docs-comp-card:not([hidden])").count();
    assert.ok(formsFilteredCount > 0, "Expected matching forms components for query 'in'");
    await page.reload({ waitUntil: "load" });
    const reloadedSearch = await page.evaluate(() => new URL(location.href).search);
    assert.equal(reloadedSearch, "?cat=forms&q=in");
    assert.equal(await page.locator("#catalog-filter").inputValue(), "in");
    assert.equal(await page.locator(".docs-comp-card:not([hidden])").count(), formsFilteredCount);

    // Desktop (1440px) cookbook editor must have generous uncompressed width, no wrapping, smart Enter, and Undo
    await page.goto(origin + "/docs/cookbook/state-reactive-store/", { waitUntil: "load" });
    const desktopEditorMetrics = await page.evaluate(() => {
      const ed = document.querySelector("#cookbook-editor");
      const hl = document.querySelector("#cookbook-editor-highlight");
      return {
        tocCount: document.querySelectorAll(".docs-toc").length,
        editorWidth: Math.round(ed.getBoundingClientRect().width),
        canScrollX: ed.scrollWidth > ed.clientWidth,
        whiteSpace: getComputedStyle(ed).whiteSpace,
        hlWhiteSpace: getComputedStyle(hl).whiteSpace,
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    });
    assert.equal(desktopEditorMetrics.tocCount, 0, "Cookbook recipe page should omit right TOC rail to give split-pane full width");
    assert.ok(desktopEditorMetrics.editorWidth >= 540, `Expected wide desktop editor >= 540px, got ${desktopEditorMetrics.editorWidth}px`);
    assert.equal(desktopEditorMetrics.canScrollX, true, "Desktop editor should horizontally scroll long lines");
    assert.equal(desktopEditorMetrics.whiteSpace, "pre");
    assert.equal(desktopEditorMetrics.hlWhiteSpace, "pre");
    assert.equal(desktopEditorMetrics.pageOverflow, false);

    const desktopEd = page.locator("#cookbook-editor");
    await desktopEd.focus();
    await desktopEd.fill("function demo() {}");
    await page.evaluate(() => {
      const ed = document.querySelector("#cookbook-editor");
      ed.setSelectionRange(17, 17);
    });
    await page.keyboard.press("Enter");
    assert.equal(await desktopEd.inputValue(), "function demo() {\n    \n}", "Enter between {} must expand with 4-space inner indent");
    await page.keyboard.press("Control+z");
    assert.equal(await desktopEd.inputValue(), "function demo() {}", "Control+z must undo smart Enter cleanly");
    assert.equal(await page.evaluate(() => Boolean(document.querySelector("[style]"))), false, "Zero inline styles after desktop editor interactions");

    assert.deepEqual(errors, []);
    console.log(`Static site validated in Chromium: ${routes.length} HTML routes.`);
    await browser.close();
    browser = undefined;
    await verifyZoom(executablePath, origin, routes);
    if (process.env.VUI_LIGHTHOUSE === "1") await verifyLighthouse(executablePath, origin, routes);
  } finally {
    await browser?.close();
    server.close();
  }
}

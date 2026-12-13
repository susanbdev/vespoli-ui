import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { chromium, firefox, webkit } from "playwright";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const SITE_DIST = path.join(DOCS_DIST, "site");
const requireFromHere = createRequire(import.meta.url);

interface AxeViolationItem {
  readonly id: string;
  readonly impact?: string | null;
  readonly description: string;
  readonly nodes: ReadonlyArray<{ readonly target: readonly string[]; readonly html: string }>;
}

interface BrowserMatrixEntry {
  readonly engine: "chromium" | "firefox" | "webkit";
  readonly available: boolean;
  readonly version?: string;
  readonly note?: string;
}

function resolveChromiumPath(): string | undefined {
  const candidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  const bundled = chromium.executablePath();
  return fs.existsSync(bundled) ? bundled : undefined;
}

async function bundleClientInMemory(): Promise<string> {
  const res = await esbuild.build({
    entryPoints: [
      path.join(REPO_ROOT, "packages", "docs", "src", "showcase-client.tsx")
    ],
    bundle: true,
    minify: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    jsx: "automatic",
    define: {
      "process.env.NODE_ENV": '"production"'
    }
  });
  return res.outputFiles[0]!.text;
}

function trackCsp(): void {
  (window as unknown as { __vuiCspViolations: string[] }).__vuiCspViolations = [];
  document.addEventListener("securitypolicyviolation", (ev) => {
    (window as unknown as { __vuiCspViolations: string[] }).__vuiCspViolations.push(
      `${ev.violatedDirective}:${ev.blockedURI}`
    );
  });
}

async function main(): Promise<void> {
  if (!fs.existsSync(path.join(SITE_DIST, "styles.css"))) {
    throw new Error("Missing packages/docs/dist/site/styles.css -- run npm run docs:build first");
  }

  const { handleEdgeShowcaseRequest } = (await import(
    pathToFileURL(path.join(SITE_DIST, "edge-worker.js")).href
  )) as {
    handleEdgeShowcaseRequest: (req: Request) => Promise<Response>;
  };

  const clientJsCode = await bundleClientInMemory();
  const stylesCss = fs.readFileSync(path.join(SITE_DIST, "styles.css"), "utf8");
  const axeSource = fs.readFileSync(requireFromHere.resolve("axe-core"), "utf8");

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

    if (reqUrl.pathname === "/styles.css") {
      res.writeHead(200, {
        "Content-Type": "text/css; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(stylesCss);
      return;
    }

    if (reqUrl.pathname === "/showcase-client.js") {
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(clientJsCode);
      return;
    }

    if (reqUrl.pathname === "/__axe.js") {
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(axeSource);
      return;
    }

    if (reqUrl.pathname.startsWith("/fonts/")) {
      const fontName = path.basename(reqUrl.pathname);
      const fontPath = path.join(SITE_DIST, "fonts", fontName);
      if (fs.existsSync(fontPath)) {
        res.writeHead(200, {
          "Content-Type": "font/woff2",
          "Cache-Control": "public, max-age=31536000, immutable"
        });
        res.end(fs.readFileSync(fontPath));
        return;
      }
      res.writeHead(404);
      res.end();
      return;
    }

    const webReq = new Request(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}${req.url ?? "/"}`,
      {
        method: req.method ?? "GET",
        headers: req.headers as Record<string, string>
      }
    );
    const webRes = await handleEdgeShowcaseRequest(webReq);
    const outHeaders: Record<string, string> = {};
    webRes.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    res.writeHead(webRes.status, outHeaders);
    const ab = await webRes.arrayBuffer();
    res.end(Buffer.from(ab));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const browserMatrix: BrowserMatrixEntry[] = [];
  const chromeBin = resolveChromiumPath();
  if (!chromeBin) {
    await new Promise<void>((r) => server.close(() => r()));
    throw new Error("No local Chromium/Google Chrome binary available for real-browser verification");
  }

  const verifySecondaryEngine = async (
    engineName: "firefox" | "webkit",
    launcher: typeof firefox | typeof webkit
  ): Promise<BrowserMatrixEntry> => {
    const binPath = launcher.executablePath();
    if (!fs.existsSync(binPath)) {
      return {
        engine: engineName,
        available: false,
        note: "Engine binary not present in offline image"
      };
    }
    let secBrowser: Awaited<ReturnType<typeof launcher.launch>> | null = null;
    try {
      secBrowser = await launcher.launch({ headless: true });
      const ver = secBrowser.version();
      const ctx = await secBrowser.newContext({ viewport: { width: 1280, height: 900 } });
      const pg = await ctx.newPage();
      await pg.addInitScript(trackCsp);
      const errs: string[] = [];
      pg.on("pageerror", (e) => errs.push(e.message));
      await pg.goto(`${baseUrl}/?theme=verdant`, { waitUntil: "networkidle" });
      await pg.addScriptTag({ url: "/__axe.js" });
      const axeRes = await pg.evaluate(async () => {
        const axeObj = (
          window as unknown as {
            axe: {
              run: (
                d: Document,
                o: Record<string, unknown>
              ) => Promise<{ violations: AxeViolationItem[] }>;
            };
          }
        ).axe;
        return axeObj.run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
          }
        });
      });
      assert.equal(
        axeRes.violations.length,
        0,
        `${engineName} reported ${axeRes.violations.length} WCAG 2.2 AA violations`
      );
      // Verify ViewTransition graceful fallback + <dialog> top-layer in Firefox/WebKit
      await pg.getByTestId("card-morph-toggle").click();
      await pg.getByTestId("expanded-morph-card").waitFor({ state: "visible" });
      await pg.getByTestId("open-dialog-btn").click();
      await pg.waitForFunction(() => {
        const d = document.querySelector(
          '[data-testid="promo-dialog"]'
        ) as HTMLDialogElement | null;
        return Boolean(d && d.open);
      });
      await pg.keyboard.press("Escape");
      await pg.waitForFunction(() => !document.querySelector<HTMLDialogElement>('[data-testid="promo-dialog"]')?.open);
      assert.deepEqual(await pg.evaluate(() => (window as unknown as { __vuiCspViolations: string[] }).__vuiCspViolations), []);
      assert.deepEqual(errs, [], `${engineName} page errors: ${errs.join("; ")}`);
      return {
        engine: engineName,
        available: true,
        version: ver,
        note: "Verified SSR hydration, strict CSP, WCAG 2.2 AA (0 violations), Dialog, and motion fallback"
      };
    } finally {
      await secBrowser?.close();
    }
  };

  const forcedColorsOnly = process.argv.includes("--forced-colors-only");
  if (!forcedColorsOnly) {
    try {
      for (const engine of [firefox, webkit]) {
        const name = engine === firefox ? "firefox" : "webkit";
        const result = await verifySecondaryEngine(name, engine);
        console.log("[test:browser]", name, result.version, result.note);
        if (process.argv.includes("--require-secondary")) assert.ok(result.available, name + " is required");
        browserMatrix.push(result);
      }
    } catch (error) {
      server.close();
      throw error;
    }
    if (process.argv.includes("--require-secondary")) {
      server.close();
      return;
    }
  }

  const browser = await chromium.launch({
    executablePath: chromeBin,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  try {
    const browserVersion = browser.version();
    browserMatrix.unshift({
      engine: "chromium",
      available: true,
      version: browserVersion
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 }
    });
    const page = await context.newPage();

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.addInitScript(trackCsp);

    await page.goto(`${baseUrl}/?theme=verdant`, { waitUntil: "networkidle" });

    const glyphFaces = await page.evaluate(async () => {
      const faces = await document.fonts.load('16px "vui-glyphs"', "\uE001\uE002\uE003\uE004\uE005\uE006\uE007\uE008");
      return faces.map((face) => face.status);
    });
    assert.deepEqual(glyphFaces, ["loaded"], "The packaged glyph font must load in Chromium");

    // 1. Verify @susanbdev/lifecycle usePaint & useRender under StrictMode in a real browser
    await page.waitForFunction(() => {
      const hud = document.querySelector('[data-testid="lifecycle-hud"]');
      const paint = hud?.getAttribute("data-paint") ?? "";
      const commits = hud?.getAttribute("data-commits") ?? "0";
      return (paint.startsWith("fp:") || paint.startsWith("fcp:")) && commits === "1";
    });

    const initialPaintAttr = await page
      .locator('[data-testid="lifecycle-hud"]')
      .getAttribute("data-paint");
    assert.equal(
      Boolean(initialPaintAttr?.startsWith("fp:") || initialPaintAttr?.startsWith("fcp:")),
      true,
      `Expected real browser paint observation, got ${String(initialPaintAttr)}`
    );

    // Load axe-core from same-origin ('self') under strict CSP
    await page.addScriptTag({ url: "/__axe.js" });

    const runAxeAudit = async (themeLabel: string, auditPage = page): Promise<number> => {
      const results = await auditPage.evaluate(async () => {
        const finiteAnims = document
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
        if (finiteAnims.length > 0) {
          await Promise.all(finiteAnims.map((a) => a.finished.catch(() => undefined)));
        }
        const axeGlobal = (
          window as unknown as {
            axe: {
              run: (
                ctx: Document,
                opts: Record<string, unknown>
              ) => Promise<{ violations: AxeViolationItem[] }>;
            };
          }
        ).axe;
        return axeGlobal.run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
          }
        });
      });

      if (results.violations.length > 0) {
        const details = results.violations
          .map(
            (v) =>
              `${v.id} (${v.impact ?? "unknown"}): ${v.description} -> ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`
          )
          .join("\n  ");
        throw new Error(`WCAG 2.2 AA violations in ${themeLabel}:\n  ${details}`);
      }
      return 0;
    };

    const forcedColorsAudits: Array<{ theme: string; headingContrast: number }> = [];
    const forcedColorsPage = await context.newPage();
    try {
      await forcedColorsPage.emulateMedia({ forcedColors: "active" });
      for (const [theme, query] of [
        ["verdant-dark", "theme=verdant&dark=1"],
        ["dense", "theme=dense"]
      ]) {
        await forcedColorsPage.goto(`${baseUrl}/?${query}`, { waitUntil: "networkidle" });
        assert.ok(await forcedColorsPage.evaluate(() => matchMedia("(forced-colors: active)").matches));
        assert.equal(await forcedColorsPage.locator("html").getAttribute("data-theme"), "dark");
        const preset = theme === "verdant-dark" ? "verdant" : theme;
        assert.equal(await forcedColorsPage.locator("html").getAttribute("data-vui-theme"), preset);
        await forcedColorsPage.addScriptTag({ url: "/__axe.js" });
        await runAxeAudit(`${theme} (forced colors)`, forcedColorsPage);

        const headingContrast = await forcedColorsPage.locator("h1").evaluate((heading) => {
          const luminance = (color: string) => {
            const channels = color.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map((value) => {
              const srgb = Number(value) / 255;
              return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
            });
            if (channels?.length !== 3) throw new Error(`Unexpected computed color: ${color}`);
            return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
          };
          const foreground = luminance(getComputedStyle(heading).color);
          const background = luminance(getComputedStyle(document.body).backgroundColor);
          return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
        });
        assert.ok(headingContrast >= 4.5, `${theme} heading contrast: ${headingContrast}`);

        await forcedColorsPage.keyboard.press("Tab");
        const focus = await forcedColorsPage.locator(":focus-visible").evaluate((element) => {
          const style = getComputedStyle(element);
          return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
        });
        assert.equal(focus.style, "solid", `${theme} keyboard focus outline`);
        assert.ok(focus.width >= 2, `${theme} keyboard focus outline width: ${focus.width}px`);
        const activeTheme = forcedColorsPage.getByTestId(`theme-${preset}`);
        assert.equal(await activeTheme.getAttribute("aria-pressed"), "true");
        assert.equal(
          await activeTheme.evaluate((element) => getComputedStyle(element).textDecorationLine),
          "underline",
          `${theme} active theme indicator`
        );
        forcedColorsAudits.push({ theme, headingContrast });
      }
    } finally {
      await forcedColorsPage.close();
    }
    console.log(`[test:browser] Forced colors PASS | ${forcedColorsAudits.map(
      ({ theme, headingContrast }) => `${theme}: ${headingContrast.toFixed(2)}:1`
    ).join(" | ")} | axe_violations=0`);
    if (forcedColorsOnly) return;

    // 2. Run WCAG 2.2 AA audit across all 4 themes + dark mode
    const auditedThemes: string[] = [];
    await runAxeAudit("verdant-light");
    auditedThemes.push("verdant-light");

    await page.getByTestId("toggle-dark-mode").click();
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-theme") === "dark"
    );
    await runAxeAudit("verdant-dark");
    auditedThemes.push("verdant-dark");

    // Return to light scheme before testing editorial & expressive light themes
    await page.getByTestId("toggle-dark-mode").click();
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-theme") === "light"
    );

    for (const themeId of ["editorial", "expressive", "dense"] as const) {
      await page.getByTestId(`theme-${themeId}`).click();
      await page.waitForFunction(
        (expected) =>
          document.documentElement.getAttribute("data-vui-theme") === expected,
        themeId
      );
      await runAxeAudit(themeId);
      auditedThemes.push(themeId);
    }

    // Switch back to verdant for interactive overlay/keyboard/motion workflows
    await page.getByTestId("theme-verdant").click();
    await page.getByTestId("toggle-dark-mode").click();

    // 3. Verify View Transitions + useMotion via Card -> Detail morph
    await page.getByTestId("card-morph-toggle").click();
    await page.getByTestId("expanded-morph-card").waitFor({ state: "visible" });
    const motionsAfterMorph = Number(
      (await page.getByTestId("lifecycle-hud").getAttribute("data-motions")) ?? "0"
    );
    assert.equal(
      motionsAfterMorph >= 1,
      true,
      "Expected real browser View Transition to increment useMotion counter"
    );

    // 4. Verify useOperation + Async Origin Continuity (Button -> Pending -> Resolved & Error)
    await page.getByTestId("async-action-btn").click();
    await page.getByTestId("async-status-alert").waitFor({ state: "visible" });
    const opEvents =
      (await page.getByTestId("lifecycle-hud").getAttribute("data-op-events")) ?? "";
    assert.equal(opEvents.includes("loading-start"), true);
    assert.equal(opEvents.includes("success"), true);
    assert.equal(opEvents.includes("loading-end"), true);

    await page.getByTestId("async-fail-btn").click();
    await page.getByTestId("async-error-panel").waitFor({ state: "visible" });

    // 5. Verify native <dialog> top-layer showModal(), Escape / Close, and focus restoration
    const openDialogBtn = page.getByTestId("open-dialog-btn");
    await openDialogBtn.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => {
      const el = document.querySelector(
        '[data-testid="promo-dialog"]'
      ) as HTMLDialogElement | null;
      return Boolean(el && el.open && el.matches(":modal"));
    });

    await page.getByTestId("close-dialog-btn").click();
    await page.waitForFunction(() => {
      const el = document.querySelector(
        '[data-testid="promo-dialog"]'
      ) as HTMLDialogElement | null;
      return Boolean(el && !el.open);
    });

    // 6. Verify Row -> Inspector morph open & close
    await page.getByTestId("row-inspect-0").click();
    await page.waitForFunction(() => {
      const el = document.querySelector(
        '[data-testid="row-inspector"]'
      ) as HTMLDialogElement | null;
      return Boolean(el && el.open && el.matches(":modal"));
    });
    await page.getByTestId("close-inspector-btn").click();
    await page.waitForFunction(() => {
      const el = document.querySelector(
        '[data-testid="row-inspector"]'
      ) as HTMLDialogElement | null;
      return Boolean(el && !el.open);
    });

    // 7. Verify native Popover API top-layer promotion
    await page.getByTestId("open-popover-btn").click();
    const isPopoverOpen = await page
      .getByTestId("info-popover")
      .evaluate((el) => el.matches(":popover-open"));
    assert.equal(isPopoverOpen, true, "Popover must match native :popover-open");
    await page.keyboard.press("Escape");

    // 8. Verify Keyboard Combobox navigation (ArrowDown / Enter / Escape)
    const combo = page.getByTestId("env-combobox");
    await combo.fill("");
    await page.getByTestId("env-listbox").waitFor({ state: "visible" });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await combo.inputValue(), "canary");
    await page.keyboard.press("ArrowDown");
    await page.getByTestId("env-listbox").waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await page.getByTestId("env-listbox").waitFor({ state: "detached" });

    // 9. Verify prefers-reduced-motion fallback
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByTestId("page-next-btn").click();
    const pageText = await page.getByTestId("page-indicator").textContent();
    assert.equal(pageText?.includes("Rows 6..10"), true);

    // 10. Confirm 0 CSP violations, 0 page errors, and 0 hydration/console errors
    const cspViolations = await page.evaluate(
      () => (window as unknown as { __vuiCspViolations: string[] }).__vuiCspViolations
    );
    assert.deepEqual(cspViolations, [], "Strict CSP must record 0 violations");
    assert.deepEqual(pageErrors, [], "Browser runtime must record 0 uncaught page errors");
    assert.deepEqual(
      consoleErrors,
      [],
      `Browser console must record 0 errors (got: ${consoleErrors.join("; ")})`
    );

    const report = {
      timestamp: new Date().toISOString(),
      browserMatrix,
      auditedThemes,
      forcedColorsAudits,
      wcagLevel: "WCAG 2.2 AA",
      axeViolations: 0,
      cspViolations: 0,
      hydrationErrors: 0,
      paintMetricSample: initialPaintAttr,
      verifiedCapabilities: [
        "Strict CSP (style-src 'self'; script-src 'self')",
        "WCAG 2.2 AA axe-core across verdant-light, verdant-dark, editorial, expressive, dense",
        "@susanbdev/lifecycle usePaint, useRender, useMotion, useOperation under React 19 StrictMode",
        "Native HTMLDialogElement :modal top-layer Dialog and Inspector",
        "Native Popover API :popover-open and Escape light-dismiss",
        "Keyboard ARIA 1.2 Combobox ArrowDown/Enter/Escape",
        "View Transitions API + prefers-reduced-motion fallback"
      ]
    };

    fs.mkdirSync(DOCS_DIST, { recursive: true });
    fs.writeFileSync(
      path.join(DOCS_DIST, "browser-report.json"),
      JSON.stringify(report, null, 2) + "\n",
      "utf8"
    );

    console.log(
      `[test:browser] PASS | chromium=${browserVersion} | themes=${auditedThemes.length} | axe_violations=0 | csp_violations=0 | paint=${String(initialPaintAttr)}`
    );
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
}

main().catch((err: unknown) => {
  console.error("[test:browser] FAIL:", err);
  process.exit(1);
});

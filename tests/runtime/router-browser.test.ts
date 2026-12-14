import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const GLYPH_WOFF2_PATH = path.join(REPO_ROOT, "packages", "ui", "dist", "fonts", "vui-glyphs.woff2");

// Valid 1x1 transparent PNG image (67 bytes) for real browser decode verification.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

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

const CLIENT_APP_TSX = `
import { createElement as h, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createRouter, type RouteRecord } from "@susanbdev/router";
import { q } from "@susanbdev/router/query";
import {
  RouterOutlet,
  RouterScope,
  useHistory,
  useParams,
  useQuery,
  useRouter,
  useRouteTransition
} from "@susanbdev/router/react";
import { Link } from "@susanbdev/ui";

const FilterSchema = {
  page: q.integer().min(1).default(1),
  sort: q.enum(["newest", "oldest"] as const).default("newest")
};

const events = (window.__routerEvents = window.__routerEvents || []);
const vtLog = (window.__vtLog = window.__vtLog || []);
window.__bootCount = (window.__bootCount || 0) + 1;

function HomePage() {
  const hist = useHistory((s) => ({
    index: s.index,
    length: s.length,
    canGoBack: s.canGoBack,
    canGoForward: s.canGoForward
  }));
  const [statusNote, setStatusNote] = useState("idle");

  return h(
    "main",
    { id: "main-view", className: "tall-page" },
    h("h1", { id: "heading" }, "Home"),
    h("p", { "data-testid": "hist-meta" }, JSON.stringify(hist)),
    h("p", { "data-testid": "guard-note" }, statusNote),
    h("div", { className: "scroll-spacer" }),
    h(
      "nav",
      null,
      h("a", { href: "/gallery", id: "native-gallery-link" }, "Native Gallery"),
      " ",
      h(Link, { href: "/posts/42", "data-testid": "ui-post-link" }, "Post 42"),
      " ",
      h(Link, { href: "/about", "data-testid": "ui-about-link" }, "About")
    ),
    h(
      "button",
      {
        type: "button",
        "data-testid": "enable-guard-btn",
        onClick: () => setStatusNote("guarded")
      },
      "Mark"
    )
  );
}

function GalleryPage() {
  const router = useRouter();
  const [imgDone, setImgDone] = useState(false);

  useRouteTransition({
    onRouteTransitionStart: (ctx) => events.push("hook:RouteStart:" + ctx.to.pathname),
    onRouteTransitionEnd: (ctx) => events.push("hook:RouteEnd:" + ctx.to.pathname)
  });

  return h(
    "main",
    { id: "main-view", className: "tall-page" },
    h("h1", { id: "heading" }, "Gallery"),
    h(
      "img",
      {
        id: "hero-img",
        src: "/hero.png",
        alt: "Hero",
        width: 1,
        height: 1,
        onLoad: () => setImgDone(true)
      }
    ),
    h("span", { "data-testid": "img-state" }, imgDone ? "loaded" : "pending"),
    h("span", { "data-testid": "glyph-sample", className: "glyph" }, "\\uE001"),
    h(
      "button",
      {
        type: "button",
        "data-testid": "go-post-btn",
        onClick: () => void router.push("/posts/42")
      },
      "To Post"
    )
  );
}

function PostPage() {
  const params = useParams();
  const [query, setQuery] = useQuery(FilterSchema);
  const hist = useHistory((s) => ({
    index: s.index,
    length: s.length,
    canGoBack: s.canGoBack,
    canGoForward: s.canGoForward
  }));
  const histApi = useHistory();
  const router = useRouter();

  return h(
    "main",
    { id: "main-view" },
    h("h1", { id: "heading" }, "Post " + String(params.id || "")),
    h("p", { "data-testid": "query-state" }, JSON.stringify(query)),
    h("p", { "data-testid": "hist-meta" }, JSON.stringify(hist)),
    h(
      "button",
      {
        type: "button",
        "data-testid": "batch-query-btn",
        onClick: () => {
          setQuery({ page: 2 });
          setQuery({ sort: "oldest" });
        }
      },
      "Batch Query"
    ),
    h(
      "button",
      {
        type: "button",
        "data-testid": "push-home-btn",
        onClick: () => void router.push("/")
      },
      "Go Home"
    ),
    h(
      "button",
      {
        type: "button",
        "data-testid": "install-blocker-btn",
        onClick: () => {
          const unsub = histApi.block(() => false);
          window.__releaseBlocker = unsub;
        }
      },
      "Block Nav"
    )
  );
}

function AboutPage() {
  return h(
    "main",
    { id: "main-view" },
    h("h1", { id: "heading" }, "About")
  );
}

const routes: RouteRecord[] = [
  { path: "/", meta: { title: "Home" }, component: HomePage },
  { path: "/gallery", meta: { title: "Gallery" }, component: GalleryPage },
  { path: "/posts/[id]", meta: { title: "Post" }, component: PostPage },
  { path: "/about", meta: { title: "About" }, component: AboutPage }
];

const router = createRouter({
  routes,
  prefetch: "none",
  assetManifest: {
    version: "1",
    routes: {
      "/gallery": [
        { url: "/hero.png", kind: "image", decodeBeforeSwap: true, preload: true },
        { url: "/vui-glyphs.woff2", kind: "font", fontFamily: "vui-glyphs", preload: true }
      ]
    }
  },
  onRouteTransitionStart: (ctx) => events.push("RouteStart:" + ctx.to.pathname),
  onPreAnimationTransitionStart: (ctx) => events.push("PreAnimStart:" + ctx.to.pathname),
  onPreAnimationTransitionEnd: (ctx) => events.push("PreAnimEnd:" + ctx.to.pathname),
  onTransitionAnimationStart: (ctx) => events.push("AnimStart:" + ctx.to.pathname),
  onTransitionAnimationEnd: (ctx) => events.push("AnimEnd:" + ctx.to.pathname),
  onRouteTransitionEnd: (ctx) => events.push("RouteEnd:" + ctx.to.pathname)
});

window.__router = router;

function App() {
  useEffect(() => router.start(), []);
  return h(
    RouterScope,
    { router, flushSync },
    h(RouterOutlet)
  );
}

const mountNode = document.getElementById("root");
if (!mountNode) throw new Error("Missing #root mount element");
createRoot(mountNode).render(h(App));
`;

async function bundleBrowserApp(): Promise<string> {
  const res = await esbuild({
    stdin: {
      contents: CLIENT_APP_TSX,
      resolveDir: REPO_ROOT,
      loader: "tsx",
      sourcefile: "router-browser-fixture.tsx"
    },
    bundle: true,
    minify: false,
    write: false,
    format: "esm",
    platform: "browser",
    target: ["es2023"],
    jsx: "automatic",
    tsconfigRaw: {},
    define: {
      "process.env.NODE_ENV": '"production"'
    },
    plugins: [
      {
        name: "local-router-dist",
        setup(build) {
          build.onResolve({ filter: /^@susanbdev\/router(?:\/(query|assets|react))?$/ }, (args) => {
            const sub = args.path === "@susanbdev/router" ? "index" : args.path.slice("@susanbdev/router/".length);
            return { path: path.join(REPO_ROOT, "packages", "router", "dist", `${sub}.js`) };
          });
        }
      }
    ]
  });
  return res.outputFiles[0]!.text;
}

describe("Chromium E2E -- @susanbdev/router CSP, native links, View Transitions, assets, query, reduced motion, and history fallback", () => {
  it("runs real browser flows under strict CSP with Navigation API and legacy History fallback", async () => {
    const chromeBin = resolveChromiumPath();
    assert.ok(chromeBin, "Expected Chromium/Chrome executable for E2E router verification");

    const appJs = await bundleBrowserApp();
    const glyphWoff2 = fs.readFileSync(GLYPH_WOFF2_PATH);
    const stylesCss = `
@font-face {
  font-family: "vui-glyphs";
  src: url("/vui-glyphs.woff2") format("woff2");
  font-display: block;
}
html, body {
  margin: 0;
  padding: 0;
  font-family: system-ui, sans-serif;
}
.tall-page {
  min-height: 2400px;
}
.scroll-spacer {
  height: 720px;
}
.glyph {
  font-family: "vui-glyphs", monospace;
}
`;
    const shellHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Router E2E</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/app.js"></script>
</body>
</html>
`;

    let heroHits = 0;
    let fontHits = 0;
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const cspHeader =
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'";

      if (reqUrl.pathname === "/styles.css") {
        res.writeHead(200, {
          "Content-Type": "text/css; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": cspHeader
        });
        res.end(stylesCss);
        return;
      }
      if (reqUrl.pathname === "/app.js") {
        res.writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": cspHeader
        });
        res.end(appJs);
        return;
      }
      if (reqUrl.pathname === "/hero.png") {
        heroHits += 1;
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=300",
          "Content-Security-Policy": cspHeader
        });
        res.end(TINY_PNG);
        return;
      }
      if (reqUrl.pathname === "/vui-glyphs.woff2") {
        fontHits += 1;
        res.writeHead(200, {
          "Content-Type": "font/woff2",
          "Cache-Control": "public, max-age=300",
          "Content-Security-Policy": cspHeader
        });
        res.end(glyphWoff2);
        return;
      }

      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": cspHeader
      });
      res.end(shellHtml);
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    let browser: Browser | undefined;
    try {
      browser = await chromium.launch({
        executablePath: chromeBin,
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"]
      });

      const attachInstrument = async (page: Page, disableNavigationApi: boolean): Promise<{
        pageErrors: string[];
        consoleErrors: string[];
      }> => {
        const pageErrors: string[] = [];
        const consoleErrors: string[] = [];
        page.on("pageerror", (e) => pageErrors.push(e.message));
        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
        await page.addInitScript((shadowNavApi: boolean) => {
          if (shadowNavApi) {
            try {
              Object.defineProperty(window, "navigation", {
                value: undefined,
                configurable: true
              });
            } catch {
              // Ignore if non-configurable
            }
          }
          const win = window as unknown as {
            __cspViolations: string[];
            __routerEvents: string[];
            __popCount: number;
          };
          win.__cspViolations = [];
          win.__routerEvents = [];
          win.__popCount = 0;
          window.addEventListener("popstate", () => {
            win.__popCount += 1;
          });
          document.addEventListener("securitypolicyviolation", (ev) => {
            win.__cspViolations.push(`${ev.violatedDirective}:${ev.blockedURI}`);
          });
          const origVT = document.startViewTransition;
          if (typeof origVT === "function") {
            document.startViewTransition = function (updateCallback) {
              win.__routerEvents.push("nativeVT");
              return origVT.call(document, updateCallback);
            };
          }
        }, disableNavigationApi);
        return { pageErrors, consoleErrors };
      };

      // --- Phase 1: Native Navigation API + Strict CSP + 6 Hooks + Assets + Query + Back/Scroll/Focus ---
      const ctx1 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
      const p1 = await ctx1.newPage();
      const errs1 = await attachInstrument(p1, false);

      await p1.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      try {
        await p1.locator("#heading").waitFor({ state: "visible", timeout: 8000 });
      } catch (err) {
        const html = await p1.content();
        throw new Error(
          `Initial mount failed (${(err as Error).message}). pageErrors=${JSON.stringify(errs1.pageErrors)} consoleErrors=${JSON.stringify(errs1.consoleErrors)} html=${html}`
        );
      }
      assert.equal(await p1.locator("#heading").textContent(), "Home");

      // Scroll down on / before navigating away so we can assert scroll restoration on back().
      await p1.evaluate(() => window.scrollTo(0, 620));
      const initialScroll = await p1.evaluate(() => window.scrollY);
      assert.ok(initialScroll >= 500, `Expected scrolled windowY >= 500, got ${initialScroll}`);

      // Click native <a href="/gallery"> (placed below .scroll-spacer so click stays scrolled)
      await p1.click("#native-gallery-link");
      await p1.waitForFunction(() => document.querySelector("#heading")?.textContent === "Gallery");
      await p1.waitForFunction(() => {
        const ev = (window as unknown as { __routerEvents: string[] }).__routerEvents;
        return ev.some((item) => item.startsWith("RouteEnd:/gallery"));
      });

      const afterGallery = await p1.evaluate(async () => {
        const w = window as unknown as {
          __bootCount: number;
          __routerEvents: string[];
          __router: { assetCache: { getStats(): { memoryEntries: number; hits: number; misses: number } } };
        };
        const fontLoaded = await document.fonts.load('16px "vui-glyphs"', "\uE001");
        return {
          href: window.location.pathname,
          bootCount: w.__bootCount,
          events: [...w.__routerEvents],
          scrollY: window.scrollY,
          activeTag: document.activeElement?.tagName ?? "",
          activeTabIndex: document.activeElement?.getAttribute("tabindex"),
          inlineStyleCount: document.querySelectorAll("[style], style").length,
          fontStatus: fontLoaded[0]?.status ?? "missing",
          assetStats: w.__router.assetCache.getStats()
        };
      });

      assert.equal(afterGallery.href, "/gallery");
      assert.equal(afterGallery.bootCount, 1, "Must remain SPA without reloading");
      assert.equal(afterGallery.scrollY, 0, "Forward link click should reset scroll to top");
      assert.equal(afterGallery.activeTag, "MAIN", "Focus should transfer to <main>");
      assert.equal(afterGallery.activeTabIndex, "-1");
      assert.equal(afterGallery.inlineStyleCount, 0, "Must emit zero inline styles or <style> tags");
      assert.equal(afterGallery.fontStatus, "loaded");
      assert.ok(heroHits >= 1, "Expected pre-animation image preload to fetch /hero.png");
      assert.ok(fontHits >= 1, "Expected /vui-glyphs.woff2 fetch");

      // Verify exact lifecycle hook order & synchronous PreAnimEnd < nativeVT < AnimStart < AnimEnd < RouteEnd
      const gStart = afterGallery.events.indexOf("RouteStart:/gallery");
      const gPreS = afterGallery.events.indexOf("PreAnimStart:/gallery");
      const gPreE = afterGallery.events.indexOf("PreAnimEnd:/gallery");
      const gVt = afterGallery.events.indexOf("nativeVT", gPreS);
      const gAnimS = afterGallery.events.indexOf("AnimStart:/gallery");
      const gAnimE = afterGallery.events.indexOf("AnimEnd:/gallery");
      const gEnd = afterGallery.events.indexOf("RouteEnd:/gallery");
      assert.ok(
        gStart >= 0 &&
          gStart < gPreS &&
          gPreS < gPreE &&
          gPreE < gVt &&
          gVt < gAnimS &&
          gAnimS < gAnimE &&
          gAnimE < gEnd,
        `Unexpected transition hook sequence: ${afterGallery.events.join(" -> ")}`
      );

      // Navigate via programmatic router.push("/posts/42") -> query batching -> browser goBack()
      await p1.getByTestId("go-post-btn").click();
      await p1.waitForFunction(() => document.querySelector("#heading")?.textContent === "Post 42");
      await p1.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/posts/42")
      );
      const beforeBatchHist = JSON.parse((await p1.getByTestId("hist-meta").textContent()) ?? "{}");

      // Synchronous multi-update query batching must produce 1 replace transition without growing history.length
      await p1.getByTestId("batch-query-btn").click();
      await p1.waitForFunction(() => window.location.search.includes("sort=oldest"));
      const afterBatchUrl = new URL(p1.url());
      assert.equal(afterBatchUrl.search, "?page=2&sort=oldest");
      const afterBatchHist = JSON.parse((await p1.getByTestId("hist-meta").textContent()) ?? "{}");
      assert.equal(
        afterBatchHist.length,
        beforeBatchHist.length,
        "Shallow replace batching must not pollute Back history stack"
      );

      // Clear prior events and click browser Back twice to return to "/" and verify scroll restoration
      await p1.evaluate(() => {
        (window as unknown as { __routerEvents: string[] }).__routerEvents.length = 0;
      });
      await p1.goBack();
      await p1.waitForFunction(() => document.querySelector("#heading")?.textContent === "Gallery");
      await p1.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/gallery")
      );
      await p1.goBack();
      await p1.waitForFunction(() => document.querySelector("#heading")?.textContent === "Home");
      await p1.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/")
      );
      const restoredScroll = await p1.evaluate(() => window.scrollY);
      assert.ok(
        restoredScroll >= 450,
        `Expected browser Back to restore scrollY near ${initialScroll}, got ${restoredScroll}`
      );

      // Click @susanbdev/ui <Link href="/posts/42">
      await p1.getByTestId("ui-post-link").click();
      await p1.waitForFunction(() => document.querySelector("#heading")?.textContent === "Post 42");
      await p1.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/posts/42")
      );
      assert.equal(await p1.evaluate(() => (window as unknown as { __bootCount: number }).__bootCount), 1);

      // Reduced motion skips animation hooks synchronously without calling startViewTransition
      await p1.emulateMedia({ reducedMotion: "reduce" });
      await p1.evaluate(() => {
        (window as unknown as { __routerEvents: string[] }).__routerEvents.length = 0;
      });
      await p1.getByTestId("push-home-btn").click();
      await p1.waitForFunction(() => document.querySelector("#heading")?.textContent === "Home");
      await p1.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/")
      );
      const reducedEvents = await p1.evaluate(
        () => (window as unknown as { __routerEvents: string[] }).__routerEvents
      );
      assert.equal(reducedEvents.includes("nativeVT"), false, "Reduced motion must skip startViewTransition");
      assert.equal(reducedEvents.includes("AnimStart:/"), false, "Reduced motion must skip AnimStart");
      assert.equal(reducedEvents.includes("AnimEnd:/"), false, "Reduced motion must skip AnimEnd");
      assert.deepEqual(reducedEvents, [
        "RouteStart:/",
        "PreAnimStart:/",
        "PreAnimEnd:/",
        "RouteEnd:/"
      ]);

      const cspViolations1 = await p1.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations
      );
      assert.deepEqual(cspViolations1, [], "Strict CSP must record 0 violations");
      assert.deepEqual(errs1.pageErrors, [], `Page errors: ${errs1.pageErrors.join("; ")}`);
      assert.deepEqual(errs1.consoleErrors, [], `Console errors: ${errs1.consoleErrors.join("; ")}`);
      await ctx1.close();

      // --- Phase 2: Legacy History API Fallback (window.navigation disabled) ---
      const ctx2 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
      const p2 = await ctx2.newPage();
      const errs2 = await attachInstrument(p2, true);

      await p2.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await p2.locator("#heading").waitFor({ state: "visible" });
      assert.equal(
        await p2.evaluate(() => typeof (window as unknown as { navigation?: unknown }).navigation),
        "undefined",
        "Legacy fallback test requires window.navigation to be shadowed as undefined"
      );

      // Native <a> interception
      await p2.click("#native-gallery-link");
      await p2.waitForFunction(() => document.querySelector("#heading")?.textContent === "Gallery");
      await p2.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/gallery")
      );
      // Programmatic push to post
      await p2.getByTestId("go-post-btn").click();
      await p2.waitForFunction(() => document.querySelector("#heading")?.textContent === "Post 42");
      await p2.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/posts/42")
      );
      const fallbackHist = JSON.parse((await p2.getByTestId("hist-meta").textContent()) ?? "{}");
      assert.equal(fallbackHist.index, 2);
      assert.equal(fallbackHist.length, 3);
      assert.equal(fallbackHist.canGoBack, true);

      // Install blocker guard, trigger back(), verify URL rolls back cleanly to /posts/42
      await p2.getByTestId("install-blocker-btn").click();
      const basePop = await p2.evaluate(
        () => (window as unknown as { __popCount: number }).__popCount
      );
      await p2.evaluate(() => {
        (window as unknown as { __router: { history: { back(): void } } }).__router.history.back();
      });
      await p2.waitForFunction(
        (target: number) =>
          (window as unknown as { __popCount: number }).__popCount >= target &&
          window.location.pathname === "/posts/42",
        basePop + 2,
        { timeout: 5000 }
      );
      assert.equal(new URL(p2.url()).pathname, "/posts/42", "Blocked back() must roll back to /posts/42");
      assert.equal(await p2.locator("#heading").textContent(), "Post 42");

      // Release blocker, goBack(), verify @susanbdev/ui <Link> still works cleanly
      await p2.evaluate(() => {
        (window as unknown as { __releaseBlocker?: () => void }).__releaseBlocker?.();
        (window as unknown as { __routerEvents: string[] }).__routerEvents.length = 0;
      });
      await p2.goBack();
      await p2.waitForFunction(() => document.querySelector("#heading")?.textContent === "Gallery");
      await p2.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/gallery")
      );
      await p2.goBack();
      await p2.waitForFunction(() => document.querySelector("#heading")?.textContent === "Home");
      await p2.waitForFunction(() =>
        (window as unknown as { __routerEvents: string[] }).__routerEvents.includes("RouteEnd:/")
      );
      await p2.getByTestId("ui-about-link").click();
      await p2.waitForFunction(() => document.querySelector("#heading")?.textContent === "About");

      assert.equal(await p2.evaluate(() => (window as unknown as { __bootCount: number }).__bootCount), 1);
      const cspViolations2 = await p2.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations
      );
      assert.deepEqual(cspViolations2, []);
      assert.deepEqual(errs2.pageErrors, []);
      assert.deepEqual(errs2.consoleErrors, []);
      await ctx2.close();
    } finally {
      await browser?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

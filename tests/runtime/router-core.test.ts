import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildHref,
  compileTrie,
  createRouter,
  matchRoute,
  sanitizeRouteUrl,
  type TransitionContext
} from "@susanbdev/router";

describe("@susanbdev/router core -- URL, trie, single-router history, and 6 transition hooks", () => {
  it("sanitizes unsafe schemes and emits canonical root-relative buildHref paths", () => {
    assert.equal(sanitizeRouteUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeRouteUrl("  java\tscript:alert(1)"), null);
    assert.equal(sanitizeRouteUrl("data:text/html,<h1>x</h1>"), null);
    assert.equal(sanitizeRouteUrl("vbscript:msgbox(1)"), null);
    assert.equal(sanitizeRouteUrl("//evil.example/path"), null);
    assert.equal(sanitizeRouteUrl("/\\evil.example/path"), null);
    assert.equal(sanitizeRouteUrl("https://evil.example/x", "https://app.local"), null);
    assert.equal(
      sanitizeRouteUrl("https://app.local/deployments/1?tab=logs#top", "https://app.local"),
      "/deployments/1?tab=logs#top"
    );

    const href = buildHref(
      "/deployments/[id]",
      { id: "rel 409/a" },
      { tab: "logs", filter: ["a", "b"], empty: undefined },
      { basePath: "/console", hash: "summary" }
    );
    assert.equal(href, "/console/deployments/rel%20409%2Fa?filter=a&filter=b&tab=logs#summary");
    assert.ok(href.startsWith("/") && !href.startsWith("//"));

    assert.equal(buildHref("/docs/[[...slug]]", {}), "/docs");
    assert.equal(buildHref("/docs/[[...slug]]", { slug: ["guides", "v1"] }), "/docs/guides/v1");
    assert.throws(() => buildHref("/docs/[...slug]", {}), /catch-all/);
  });

  it("enforces deterministic trie precedence and detects dynamic/duplicate collisions", () => {
    const trie = compileTrie([
      { id: "opt-catch", path: "/docs/[[...slug]]" },
      { id: "req-catch", path: "/files/[...rest]" },
      { id: "dyn", path: "/docs/[section]" },
      { id: "stat", path: "/docs/overview" }
    ]);

    assert.equal(matchRoute(trie, "/docs")?.id, "opt-catch");
    assert.equal(matchRoute(trie, "/docs/overview")?.id, "stat");
    assert.equal(matchRoute(trie, "/docs/routing")?.id, "dyn");
    assert.equal(matchRoute(trie, "/docs/routing")?.params.section, "routing");
    assert.equal(matchRoute(trie, "/docs/a/b/c")?.id, "opt-catch");
    assert.deepEqual(matchRoute(trie, "/docs/a/b/c")?.params.slug, ["a", "b", "c"]);
    assert.equal(matchRoute(trie, "/files"), null);
    assert.deepEqual(matchRoute(trie, "/files/x/y")?.params.rest, ["x", "y"]);
    assert.equal(matchRoute(trie, "/bad/%E0%A4%A"), null);

    assert.throws(
      () => compileTrie([{ path: "/users/[id]" }, { path: "/users/[userId]" }]),
      /Colliding dynamic parameter/
    );
    assert.throws(
      () => compileTrie([{ path: "/docs/[...slug]/edit" }]),
      /final segment/
    );
    assert.throws(
      () => compileTrie([{ path: "/about" }, { path: "/about" }]),
      /Duplicate route/
    );
  });

  it("executes all 6 transition hooks in strict order with PreAnimationEnd before sync startViewTransition", async () => {
    const events: string[] = [];
    let vtUpdateStarted = false;
    let vtUpdateFinished = false;

    const fakeDoc = {
      documentElement: {
        attrs: new Map<string, string>(),
        setAttribute(k: string, v: string) {
          this.attrs.set(k, v);
        },
        removeAttribute(k: string) {
          this.attrs.delete(k);
        }
      },
      title: "",
      querySelector: () => null,
      defaultView: {
        matchMedia: () => ({ matches: false }),
        location: { origin: "https://app.local" }
      },
      startViewTransition(arg: { update: () => void }) {
        events.push("vt:call");
        vtUpdateStarted = true;
        arg.update();
        vtUpdateFinished = true;
        events.push("vt:dom-committed");
        return {
          updateCallbackDone: Promise.resolve(),
          ready: Promise.resolve(),
          finished: Promise.resolve(),
          skipTransition() {}
        };
      }
    } as unknown as Document;

    const router = createRouter({
      initialUrl: "/",
      doc: fakeDoc,
      routes: [
        { path: "/", id: "home" },
        {
          path: "/deployments/[id]",
          id: "deploy",
          meta: { title: "Deploy Detail" },
          load: async ({ params }) => ({ id: params.id })
        }
      ]
    });

    router.onRouteTransitionStart(() => {
      events.push("1:onRouteTransitionStart");
    });
    router.onPreAnimationTransitionStart(() => {
      events.push("2:onPreAnimationTransitionStart");
      assert.equal(vtUpdateStarted, false);
    });
    router.onPreAnimationTransitionEnd(() => {
      events.push("3:onPreAnimationTransitionEnd");
      assert.equal(vtUpdateStarted, false);
      assert.equal(vtUpdateFinished, false);
    });
    router.onTransitionAnimationStart(() => {
      events.push("4:onTransitionAnimationStart");
      assert.equal(vtUpdateFinished, true);
    });
    router.onTransitionAnimationEnd(() => {
      events.push("5:onTransitionAnimationEnd");
    });
    router.onRouteTransitionEnd((ctx) => {
      events.push(`6:onRouteTransitionEnd:${ctx.outcome}:${ctx.animationOutcome}`);
    });

    const result = await router.push("/deployments/rel-1");
    assert.equal(result.outcome, "completed");
    assert.equal(result.animationOutcome, "completed");
    assert.equal(fakeDoc.title, "Deploy Detail");
    assert.deepEqual(events, [
      "1:onRouteTransitionStart",
      "2:onPreAnimationTransitionStart",
      "3:onPreAnimationTransitionEnd",
      "vt:call",
      "vt:dom-committed",
      "4:onTransitionAnimationStart",
      "5:onTransitionAnimationEnd",
      "6:onRouteTransitionEnd:completed:completed"
    ]);
  });

  it("skips animation hooks synchronously under prefers-reduced-motion with zero start/end mismatch", async () => {
    const events: string[] = [];
    const reducedDoc = {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      defaultView: { matchMedia: () => ({ matches: true }) },
      startViewTransition() {
        throw new Error("startViewTransition must not be called under reduced motion");
      }
    } as unknown as Document;

    const router = createRouter({
      initialUrl: "/",
      doc: reducedDoc,
      routes: [{ path: "/" }, { path: "/settings" }],
      onRouteTransitionStart: () => {
        events.push("route-start");
      },
      onPreAnimationTransitionStart: () => {
        events.push("pre-start");
      },
      onPreAnimationTransitionEnd: () => {
        events.push("pre-end");
      },
      onTransitionAnimationStart: () => {
        events.push("anim-start-UNEXPECTED");
      },
      onTransitionAnimationEnd: () => {
        events.push("anim-end-UNEXPECTED");
      },
      onRouteTransitionEnd: (ctx) => {
        events.push(`route-end:${ctx.animationOutcome}`);
      }
    });

    const res = await router.push("/settings");
    assert.equal(res.outcome, "completed");
    assert.equal(res.animationOutcome, "reduced-motion");
    assert.deepEqual(events, ["route-start", "pre-start", "pre-end", "route-end:reduced-motion"]);
  });

  it("guarantees closed Start/End pairs on cancel, redirect, supersede, and coordinates shared VT owner", async () => {
    const log: string[] = [];
    let ownerCancelled = false;
    const ownerSym = Symbol.for("@susanbdev/view-transition-owner");
    const doc = {
      [ownerSym]: {
        owner: "ui",
        cancel(reason: string) {
          ownerCancelled = true;
          log.push("prev-owner:" + reason);
        }
      },
      documentElement: { setAttribute() {}, removeAttribute() {} },
      defaultView: { matchMedia: () => ({ matches: true }) }
    } as unknown as Document;

    const router = createRouter({
      initialUrl: "/",
      doc,
      routes: [
        { path: "/" },
        { path: "/private" },
        { path: "/login" },
        {
          path: "/slow",
          load: async ({ signal }) => {
            await new Promise((resolve) => {
              signal.addEventListener("abort", resolve, { once: true });
            });
            return null;
          }
        },
        { path: "/fast", load: () => ({ ok: true }) }
      ]
    });

    router.onRouteTransitionStart((ctx: TransitionContext) => {
      log.push(`start:${ctx.to.pathname}`);
      if (ctx.to.pathname === "/private") ctx.redirect("/login");
    });
    router.onRouteTransitionEnd((ctx: TransitionContext) => {
      log.push(`end:${ctx.to.pathname}:${ctx.outcome}`);
    });

    const redirected = await router.push("/private");
    assert.equal(ownerCancelled, true);
    assert.equal(redirected.location.pathname, "/login");
    assert.deepEqual(log, [
      "prev-owner:superseded",
      "start:/private",
      "end:/private:redirected",
      "start:/login",
      "end:/login:completed"
    ]);

    log.length = 0;
    const slowPromise = router.push("/slow");
    await Promise.resolve();
    const fastPromise = router.push("/fast");
    const [slowRes, fastRes] = await Promise.all([slowPromise, fastPromise]);
    assert.equal(slowRes.outcome, "superseded");
    assert.equal(fastRes.outcome, "completed");
    assert.equal(router.getSnapshot().location.pathname, "/fast");
    assert.ok(log.includes("end:/slow:superseded"));
    assert.ok(log.includes("end:/fast:completed"));
  });

  it("supports unified history escape hatch, guards, and Navigation API sync blockers without raw pushState/replaceState", async () => {
    const router = createRouter({
      initialUrl: "/a",
      routes: [{ path: "/a" }, { path: "/b" }, { path: "/c" }]
    });

    assert.equal("engine" in router.history, false);
    assert.equal("pushState" in router.history, false);
    assert.equal("replaceState" in router.history, false);

    await router.push("/b", { state: { draft: 1 } });
    await router.push("/c");
    assert.equal(router.history.index, 2);
    assert.equal(router.history.length, 3);
    assert.equal(router.history.canGoBack, true);
    assert.equal(router.history.canGoForward, false);

    router.history.back();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(router.getSnapshot().location.pathname, "/b");
    assert.equal(router.history.canGoForward, true);

    router.history.updateCurrentState({ draft: 2 });
    assert.deepEqual(router.history.state, { draft: 2 });

    let blockedCount = 0;
    const unblock = router.history.block(() => {
      blockedCount += 1;
      return false;
    });
    const blockedRes = await router.push("/c");
    assert.equal(blockedRes.outcome, "cancelled");
    assert.equal(blockedCount, 1);
    assert.equal(router.getSnapshot().location.pathname, "/b");
    unblock();

    // Navigation API sync blocker fires preventDefault() BEFORE intercept()
    let prevented = false;
    let intercepted = false;
    const navListeners = new Map<string, Array<(ev: unknown) => void>>();
    const docListeners = new Map<string, Array<(ev: unknown) => void>>();
    const navEntries = [
      { key: "k0", id: "id0", url: "https://app.local/", index: 0, getState: () => null }
    ];
    const mockWin = {
      location: { origin: "https://app.local", pathname: "/", search: "", hash: "" },
      history: { pushState() {}, replaceState() {}, go() {}, state: null },
      navigation: {
        currentEntry: navEntries[0],
        entries: () => navEntries,
        navigate() {
          return { committed: Promise.resolve(), finished: Promise.resolve() };
        },
        traverseTo() {
          return { committed: Promise.resolve(), finished: Promise.resolve() };
        },
        back() {},
        forward() {},
        updateCurrentEntry() {},
        addEventListener(type: string, fn: (ev: unknown) => void) {
          const list = navListeners.get(type) ?? [];
          list.push(fn);
          navListeners.set(type, list);
        },
        removeEventListener() {}
      },
      document: {
        defaultView: null as unknown,
        documentElement: { setAttribute() {}, removeAttribute() {} },
        addEventListener(type: string, fn: (ev: unknown) => void) {
          const list = docListeners.get(type) ?? [];
          list.push(fn);
          docListeners.set(type, list);
        },
        removeEventListener() {},
        querySelector: () => null
      },
      addEventListener() {},
      removeEventListener() {}
    };
    mockWin.document.defaultView = mockWin;

    const navRouter = createRouter({
      win: mockWin as unknown as Window,
      doc: mockWin.document as unknown as Document,
      routes: [{ path: "/" }, { path: "/locked" }]
    });
    navRouter.start();
    navRouter.history.block(() => false);

    for (const fn of navListeners.get("navigate") ?? []) {
      fn({
        canIntercept: true,
        hashChange: false,
        downloadRequest: null,
        formData: null,
        navigationType: "push",
        cancelable: true,
        destination: { url: "https://app.local/locked", key: "k1", index: 1, getState: () => null },
        signal: new AbortController().signal,
        sourceElement: null,
        info: undefined,
        preventDefault() {
          prevented = true;
        },
        intercept() {
          intercepted = true;
        }
      });
    }
    assert.equal(prevented, true);
    assert.equal(intercepted, false);
    navRouter.stop();
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildHref,
  compileTrie,
  createRouter,
  matchRoute,
  parseLocation,
  sanitizeRouteUrl,
  type TransitionContext
} from "../../packages/router/src/index.ts";
import { runMotionLifecycle } from "@susanbdev/lifecycle/motion";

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

  it("handles basePath bounds, dot/banned buildHref params, trie mutual collisions, single-pass guards, stale guard fencing, cancel rollback, shallow abort, and lifecycle VT ownership", async () => {
    // basePath query/hash idempotence & relative resolution
    const baseLoc = parseLocation("/console/docs?a=1#b", { basePath: "/console" });
    assert.equal(baseLoc.pathname, "/docs");
    assert.equal(baseLoc.href, "/console/docs?a=1#b");
    assert.equal(
      sanitizeRouteUrl("?tab=2", "https://app.local", "https://app.local/console/docs"),
      "/console/docs?tab=2"
    );
    assert.equal(
      sanitizeRouteUrl("#sec", "https://app.local", "https://app.local/console/docs?tab=2"),
      "/console/docs?tab=2#sec"
    );
    assert.throws(() => buildHref("/u/[id]", { id: "" }), /Invalid|empty/i);
    assert.throws(() => buildHref("/u/[id]", { id: "." }), /Invalid|dot|Unsafe/i);
    assert.throws(() => buildHref("/u/[id]", { id: ".." }), /Invalid|dot|Unsafe/i);
    assert.throws(() => buildHref("/u/[id]", { __proto__: "x" } as Record<string, string>), /Disallowed|Missing/i);

    // Trie mutual static vs optional catch-all collisions in both orders
    assert.throws(
      () => compileTrie([{ path: "/docs" }, { path: "/docs/[[...slug]]" }]),
      /Colliding/
    );
    assert.throws(
      () => compileTrie([{ path: "/docs/[[...slug]]" }, { path: "/docs" }]),
      /Colliding/
    );

    // Shared View Transition coordination between @susanbdev/router and @susanbdev/lifecycle, plus vt.ready rejection
    let vtReadyReject!: () => void;
    let vtSkipped = 0;
    let routerSkipped = 0;
    let calls = 0;
    let markRouterVtEntered!: () => void;
    const routerVtEntered = new Promise<void>((r) => {
      markRouterVtEntered = r;
    });
    const ownerSym = Symbol.for("@susanbdev/view-transition-owner");
    const vtDoc = {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      defaultView: { matchMedia: () => ({ matches: false }) },
      startViewTransition(arg: (() => void) | { update: () => void }) {
        calls += 1;
        if (typeof arg === "function") {
          arg();
        } else {
          arg.update();
        }
        if (calls === 1) {
          let finishFirst!: () => void;
          const finished = new Promise<void>((r) => {
            finishFirst = r;
          });
          markRouterVtEntered();
          return {
            ready: Promise.resolve(),
            finished,
            skipTransition() {
              routerSkipped += 1;
              finishFirst();
            }
          };
        }
        if (calls === 2) {
          return {
            ready: Promise.resolve(),
            finished: Promise.resolve(),
            skipTransition() {}
          };
        }
        return {
          ready: new Promise((_r, rej) => {
            vtReadyReject = rej;
          }),
          finished: Promise.resolve(),
          skipTransition() {
            vtSkipped += 1;
          }
        };
      }
    } as unknown as Document;

    const animEvents: string[] = [];
    const vtRouter = createRouter({
      initialUrl: "/",
      doc: vtDoc,
      routes: [{ path: "/" }, { path: "/one" }, { path: "/two" }]
    });
    vtRouter.onTransitionAnimationStart(() => {
      animEvents.push("start");
    });
    vtRouter.onTransitionAnimationEnd(() => {
      animEvents.push("end");
    });

    const navVt = vtRouter.push("/one");
    await routerVtEntered;
    const motionEv = await runMotionLifecycle(() => {}, {}, { doc: vtDoc });
    assert.equal(motionEv.kind, "transition-end");
    assert.equal(routerSkipped, 1);
    assert.ok((vtDoc as unknown as Record<symbol, unknown>)[ownerSym] === undefined);
    await navVt;

    animEvents.length = 0;
    const badReadyPromise = vtRouter.push("/two");
    await new Promise((r) => setTimeout(r, 5));
    vtReadyReject();
    const badReadyRes = await badReadyPromise;
    assert.equal(badReadyRes.animationOutcome, "skipped");
    assert.deepEqual(animEvents, []);

    // router.cancel() outcome + post-commit redirect/cancel ignored
    let releaseSlow!: () => void;
    const cancelRouter = createRouter({
      initialUrl: "/",
      routes: [
        { path: "/" },
        {
          path: "/slow",
          load: () =>
            new Promise((r) => {
              releaseSlow = () => r({ ok: true });
            })
        },
        { path: "/fast" }
      ]
    });
    const cancelPromise = cancelRouter.push("/slow");
    await Promise.resolve();
    cancelRouter.cancel();
    releaseSlow();
    const cancelRes = await cancelPromise;
    assert.equal(cancelRes.outcome, "cancelled");
    assert.equal(cancelRouter.getSnapshot().location.pathname, "/");

    let postCommitAttempted = false;
    cancelRouter.onRouteTransitionEnd((ctx) => {
      postCommitAttempted = true;
      ctx.cancel();
      ctx.redirect("/slow");
    });
    const completedRes = await cancelRouter.push("/fast");
    assert.equal(postCommitAttempted, true);
    assert.equal(completedRes.outcome, "completed");
    assert.equal(cancelRouter.getSnapshot().location.pathname, "/fast");

    // Single-pass async guard, stale async guard fencing, relative nav, shallow abort, and basePath guard
    let guardCalls = 0;
    let releaseGuard1!: (v: boolean) => void;
    let releaseLoader!: () => void;
    const gRouter = createRouter({
      initialUrl: "/console/home",
      basePath: "/console",
      routes: [
        { path: "/home" },
        { path: "/first" },
        {
          path: "/second",
          load: () =>
            new Promise((r) => {
              releaseLoader = () => r({ ok: true });
            })
        }
      ]
    });
    await assert.rejects(() => gRouter.push("/outside"), /outside basePath/);
    gRouter.history.block((ev) => {
      guardCalls += 1;
      if (ev.to === "/first") {
        return new Promise<boolean>((r) => {
          releaseGuard1 = r;
        });
      }
      return true;
    });

    const pFirst = gRouter.push("/console/first");
    const pSecond = gRouter.push("?tab=2");
    await new Promise((r) => setTimeout(r, 5));
    releaseGuard1(false);
    const [rFirst, rSecond] = await Promise.all([pFirst, pSecond]);
    assert.equal(guardCalls, 2);
    assert.equal(rFirst.outcome, "superseded");
    assert.equal(rSecond.outcome, "completed");
    assert.equal(gRouter.getSnapshot().location.href, "/console/home?tab=2");

    // Shallow navigation aborts active slow full transition even when loader ignores AbortSignal
    const pSlowNav = gRouter.push("/console/second");
    await Promise.resolve();
    const pShallow = gRouter.push("?view=grid", { shallow: true });
    const [rSlowNav, rShallow] = await Promise.all([pSlowNav, pShallow]);
    releaseLoader?.();
    assert.equal(rSlowNav.outcome, "superseded");
    assert.equal(rShallow.outcome, "completed");
    assert.equal(gRouter.getSnapshot().location.href, "/console/home?view=grid");

    // Back traversal and go(0) reload under basePath preserve basePath prefix
    gRouter.history.back();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(gRouter.getSnapshot().location.href, "/console/home?tab=2");
    gRouter.history.go(0);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(gRouter.getSnapshot().location.href, "/console/home?tab=2");

    // router.cancel() after commitSync while VT finished is pending is a no-op
    let finishVt!: () => void;
    let postCommitCancelRouter!: ReturnType<typeof createRouter>;
    const postCancelDoc = {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      defaultView: { matchMedia: () => ({ matches: false }) },
      startViewTransition(arg: { update: () => void }) {
        arg.update();
        return {
          ready: Promise.resolve(),
          finished: new Promise<void>((r) => {
            finishVt = r;
          }),
          skipTransition() {}
        };
      }
    } as unknown as Document;
    postCommitCancelRouter = createRouter({
      initialUrl: "/",
      doc: postCancelDoc,
      routes: [{ path: "/" }, { path: "/after" }]
    });
    const postCancelNav = postCommitCancelRouter.push("/after");
    await new Promise((r) => setTimeout(r, 5));
    postCommitCancelRouter.cancel();
    finishVt();
    const postCancelRes = await postCancelNav;
    assert.equal(postCancelRes.outcome, "completed");
    assert.equal(postCancelRes.animationOutcome, "completed");
    assert.equal(postCommitCancelRouter.getSnapshot().location.pathname, "/after");

    // Async browser-style startViewTransition: cancel before update() prevents commit; cancel after update() is no-op
    let queuedUpdate: (() => void) | null = null;
    let resolveReady!: () => void;
    let resolveFinished!: () => void;
    let skipCalls = 0;
    let commitDomCalls = 0;
    let vtStarted!: () => void;
    const waitVtStarted = new Promise<void>((r) => {
      vtStarted = r;
    });
    const asyncVtDoc = {
      documentElement: { setAttribute() {}, removeAttribute() {} },
      defaultView: { matchMedia: () => ({ matches: false }) },
      startViewTransition(arg: { update: () => void }) {
        queuedUpdate = arg.update;
        vtStarted();
        return {
          ready: new Promise<void>((r) => {
            resolveReady = r;
          }),
          finished: new Promise<void>((r) => {
            resolveFinished = r;
          }),
          skipTransition() {
            skipCalls += 1;
          }
        };
      }
    } as unknown as Document;

    const asyncRouter = createRouter({
      initialUrl: "/",
      doc: asyncVtDoc,
      adapter: {
        commitDom() {
          commitDomCalls += 1;
        }
      },
      routes: [{ path: "/" }, { path: "/before" }, { path: "/after" }]
    });

    const pCancelledBeforeUpdate = asyncRouter.push("/before");
    await waitVtStarted;
    asyncRouter.cancel();
    assert.equal(skipCalls, 1);
    queuedUpdate!();
    const resCancelledBeforeUpdate = await pCancelledBeforeUpdate;
    assert.equal(resCancelledBeforeUpdate.outcome, "cancelled");
    assert.equal(resCancelledBeforeUpdate.animationOutcome, "skipped");
    assert.equal(commitDomCalls, 0);
    assert.equal(asyncRouter.getSnapshot().location.pathname, "/");

    let vtStarted2!: () => void;
    const waitVtStarted2 = new Promise<void>((r) => {
      vtStarted2 = r;
    });
    asyncVtDoc.startViewTransition = ((arg: { update: () => void }) => {
      queuedUpdate = arg.update;
      vtStarted2();
      return {
        ready: new Promise<void>((r) => {
          resolveReady = r;
        }),
        finished: new Promise<void>((r) => {
          resolveFinished = r;
        }),
        skipTransition() {
          skipCalls += 1;
        }
      };
    }) as unknown as Document["startViewTransition"];

    const pCompletedAfterUpdate = asyncRouter.push("/after");
    await waitVtStarted2;
    queuedUpdate!();
    resolveReady();
    await new Promise((r) => setTimeout(r, 5));
    asyncRouter.cancel();
    resolveFinished();
    const resCompletedAfterUpdate = await pCompletedAfterUpdate;
    assert.equal(resCompletedAfterUpdate.outcome, "completed");
    assert.equal(resCompletedAfterUpdate.animationOutcome, "completed");
    assert.equal(commitDomCalls, 1);
    assert.equal(asyncRouter.getSnapshot().location.pathname, "/after");
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { createRouter, type RouteRecord } from "../../packages/router/src/index.ts";
import { q } from "../../packages/router/src/query.ts";
import {
  RouterOutlet,
  RouterScope,
  useHistory,
  useParams,
  useQuery,
  useQueryParam,
  useRouter,
  useRouteTransition
} from "../../packages/router/src/react.ts";

describe("@susanbdev/router/react -- fail-closed SSR, RouterScope, RouterOutlet, selectors, and query hooks", () => {
  it("fails closed when hooks render on SSR without RouterScope", () => {
    function BareRouterProbe() {
      const r = useRouter();
      return createElement("p", null, r.location.pathname);
    }
    function BareHistoryProbe() {
      const h = useHistory();
      return createElement("p", null, String(h.length));
    }
    function BareTransitionProbe() {
      useRouteTransition({ onRouteTransitionStart: () => {} });
      return createElement("p", null, "ok");
    }

    assert.throws(
      () => renderToString(createElement(BareRouterProbe)),
      /Missing <RouterScope/
    );
    assert.throws(
      () => renderToString(createElement(BareHistoryProbe)),
      /Missing <RouterScope/
    );
    assert.throws(
      () => renderToString(createElement(BareTransitionProbe)),
      /Missing <RouterScope/
    );
  });

  it("isolates concurrent SSR RouterScopes with nested layouts, templates, query params, and error/notFound states", async () => {
    const FilterSchema = {
      page: q.integer().min(1).default(1),
      sort: q.enum(["newest", "oldest"] as const).default("newest")
    };
    const tagCodec = q.string().default("all");

    function ShellLayout({ children }: { readonly children?: ReactNode }) {
      return createElement("section", { "data-layout": "shell" }, children);
    }

    function PageTemplate({ children }: { readonly children?: ReactNode }) {
      return createElement("div", { "data-template": "true" }, children);
    }

    const routes: RouteRecord[] = [
      {
        path: "/tenants/[id]",
        layouts: [ShellLayout],
        templates: [PageTemplate],
        component: () => {
          const params = useParams<{ readonly id: string }>();
          const pathOnly = useRouter((r) => r.location.pathname);
          const hist = useHistory((h) => `${h.index}/${h.length}`);
          const [query] = useQuery(FilterSchema);
          const [tag] = useQueryParam("tag", tagCodec);
          useRouteTransition({ onRouteTransitionStart: () => {} });
          return createElement(
            "article",
            null,
            `${params.id}|${pathOnly}|${hist}|p=${query.page}|s=${query.sort}|t=${tag}`
          );
        }
      }
    ];

    const r1 = createRouter({
      initialUrl: "/tenants/alpha?page=4&sort=oldest&tag=prod",
      routes,
      notFoundComponent: () => createElement("main", null, "NotFound-1")
    });
    const r2 = createRouter({
      initialUrl: "/tenants/beta",
      routes,
      notFoundComponent: () => createElement("main", null, "NotFound-2")
    });
    const rMissing = createRouter({
      initialUrl: "/unknown",
      routes,
      notFoundComponent: () => createElement("main", null, "Scoped404")
    });

    const [html1, html2, htmlMissing] = [
      renderToString(createElement(RouterScope, { router: r1 }, createElement(RouterOutlet))),
      renderToString(createElement(RouterScope, { router: r2 }, createElement(RouterOutlet))),
      renderToString(createElement(RouterScope, { router: rMissing }, createElement(RouterOutlet)))
    ];

    assert.match(html1, /data-layout="shell"/);
    assert.match(html1, /data-template="true"/);
    assert.match(html1, /alpha\|\/tenants\/alpha\|0\/1\|p=4\|s=oldest\|t=prod/);
    assert.match(html2, /beta\|\/tenants\/beta\|0\/1\|p=1\|s=newest\|t=all/);
    assert.match(htmlMissing, /Scoped404/);

    // Verify route load error renders route error fallback cleanly
    const rError = createRouter({
      initialUrl: "/",
      routes: [
        { path: "/" },
        {
          path: "/fail",
          error: ({ error }: { readonly error: unknown }) =>
            createElement("p", { role: "alert" }, error instanceof Error ? error.message : String(error)),
          load: () => {
            throw new Error("LoadRejected");
          },
          component: () => createElement("p", null, "Never")
        }
      ]
    });
    const errRes = await rError.push("/fail");
    assert.equal(errRes.outcome, "error");
    assert.equal(rError.getSnapshot().match?.route.path, "/");
    assert.equal(rError.getSnapshot().errorLocation?.pathname, "/fail");
    assert.equal(rError.getSnapshot().errorMatch?.route.path, "/fail");
    const errHtml = renderToString(
      createElement(RouterScope, { router: rError }, createElement(RouterOutlet))
    );
    assert.match(errHtml, /data-router-outlet="true"/);
    assert.match(errHtml, /LoadRejected/);

    // Built-in default error UI redacts raw internal error text and preserves parent layouts
    const rDefaultErr = createRouter({
      initialUrl: "/ok",
      routes: [
        { path: "/ok", layouts: [ShellLayout], component: () => createElement("p", null, "OK") },
        {
          path: "/secret-fail",
          layouts: [ShellLayout],
          load: () => {
            throw new Error("SensitiveDatabaseToken");
          }
        }
      ]
    });
    const defErrRes = await rDefaultErr.push("/secret-fail");
    assert.equal(defErrRes.outcome, "error");
    assert.equal(rDefaultErr.getSnapshot().match?.route.path, "/ok");
    const defErrHtml = renderToString(
      createElement(RouterScope, { router: rDefaultErr }, createElement(RouterOutlet))
    );
    assert.match(defErrHtml, /data-layout="shell"/);
    assert.match(defErrHtml, /data-vui-router-error="true"/);
    assert.match(defErrHtml, /Route failed to load\./);
    assert.equal(defErrHtml.includes("SensitiveDatabaseToken"), false);

    // Date comparison stability via useQuery and addCommitHandler fan-out
    const DateSchema = { day: q.date().default(new Date("2026-12-01T00:00:00.000Z")) };
    const rDate = createRouter({
      initialUrl: "/dates?day=2026-12-01",
      routes: [
        {
          path: "/dates",
          component: () => {
            const [vals] = useQuery(DateSchema);
            return createElement("time", null, vals.day.toISOString().slice(0, 10));
          }
        }
      ]
    });
    const dateHtml = renderToString(
      createElement(RouterScope, { router: rDate }, createElement(RouterOutlet))
    );
    assert.match(dateHtml, /2026-12-01/);

    let h1Calls = 0;
    let h2Calls = 0;
    const unsub1 = rDate.addCommitHandler(({ commit }) => {
      h1Calls += 1;
      commit();
    });
    const unsub2 = rDate.addCommitHandler(({ commit }) => {
      h2Calls += 1;
      commit();
    });
    await rDate.push("/dates?day=2026-12-02");
    assert.equal(h1Calls, 1);
    assert.equal(h2Calls, 1);
    unsub1();
    unsub2();

    // useQuery preserves router.basePath when constructing shallow targets
    const BaseQuerySchema = { page: q.integer().default(1) };
    let capturedSetQuery!: (
      patch: { readonly page?: number | null },
      opts?: { readonly history?: "replace" | "push"; readonly scroll?: boolean }
    ) => Promise<void>;
    const rBase = createRouter({
      initialUrl: "/app/home?page=1#top",
      basePath: "/app",
      routes: [
        {
          path: "/home",
          component: () => {
            const [vals, setQuery] = useQuery(BaseQuerySchema);
            capturedSetQuery = setQuery;
            return createElement("p", null, `page=${vals.page}`);
          }
        }
      ]
    });
    const baseHtml = renderToString(
      createElement(RouterScope, { router: rBase }, createElement(RouterOutlet))
    );
    assert.match(baseHtml, /page=1/);
    await capturedSetQuery({ page: 3 });
    assert.equal(rBase.getSnapshot().location.href, "/app/home?page=3#top");
    assert.equal(rBase.getSnapshot().location.pathname, "/home");
  });
});

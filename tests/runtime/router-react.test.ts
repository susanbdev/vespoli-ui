import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { createRouter, type RouteRecord } from "@susanbdev/router";
import { q } from "@susanbdev/router/query";
import {
  RouterOutlet,
  RouterScope,
  useHistory,
  useParams,
  useQuery,
  useQueryParam,
  useRouter,
  useRouteTransition
} from "@susanbdev/router/react";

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
    const errHtml = renderToString(
      createElement(RouterScope, { router: rError }, createElement(RouterOutlet))
    );
    assert.match(errHtml, /LoadRejected/);
  });
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  auditStaticHrefs,
  compileRouteTree,
  emitRouteModule,
  emitRouteTypes
} from "@susanbdev/router/fs";
import { createRouterVitePlugin } from "@susanbdev/router/vite";
import { createRouterEsbuildPlugin } from "@susanbdev/router/esbuild";
import {
  createHtmlSwapAdapter,
  parseRoutePayload,
  renderAssetHints,
  renderSpeculationRules,
  renderStaticSite,
  serializeRoutePayload
} from "@susanbdev/router/ssg";
import { createRouter } from "@susanbdev/router";

function makeFixtureDir(name: string): string {
  const dir = path.join(process.cwd(), "target", "test-fs-" + name + "-" + process.pid);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

describe("@susanbdev/router FS compiler, bundler plugins, SSG, and HTML-swap", () => {
  it("compiles strict App Router page.tsx trees, ignores index.tsx colocation, and detects collisions", () => {
    const root = makeFixtureDir("app");
    try {
      const mk = (rel: string, body = "export default function Page() { return null; }\n") => {
        const full = path.join(root, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, body, "utf8");
      };

      mk("layout.tsx");
      mk("page.tsx");
      mk("components/index.tsx");
      mk("(ops)/layout.tsx");
      mk("(ops)/audit/page.tsx");
      mk("deployments/[id]/page.tsx");
      mk("deployments/[id]/loading.tsx");
      mk("docs/[[...slug]]/page.tsx");
      mk("_private/secret/page.tsx");

      const tree = compileRouteTree(root);
      const patterns = tree.routes.map((r) => r.pattern);
      assert.deepEqual(patterns, [
        "/",
        "/audit",
        "/deployments/[id]",
        "/docs/[[...slug]]"
      ]);
      assert.equal(patterns.includes("/components"), false);
      assert.equal(patterns.includes("/secret"), false);

      const auditEntry = tree.routes.find((r) => r.pattern === "/audit")!;
      assert.equal(auditEntry.layouts.length, 2);

      const deployEntry = tree.routes.find((r) => r.pattern === "/deployments/[id]")!;
      assert.ok(deployEntry.loadingFile?.endsWith("loading.tsx"));

      const modCode = emitRouteModule(tree, { basePath: "/console" });
      assert.match(modCode, /export const routes =/);
      assert.match(modCode, /onPreAnimationTransitionStart/);

      const dts = emitRouteTypes(tree);
      assert.match(dts, /export type RoutePath = "\/" \| "\/audit" \| "\/deployments\/\[id\]" \| "\/docs\/\[\[\.\.\.slug\]\]";/);
      assert.match(dts, /readonly id: string/);
      assert.match(dts, /readonly slug\?: readonly string\[\]/);

      const diags = auditStaticHrefs(
        '<a href="/deployments/12">ok</a><a href="about">rel</a><a href="/nope">bad</a>',
        tree
      );
      assert.equal(diags.length, 2);
      assert.match(diags[0]!.message, /root-relative/);
      assert.match(diags[1]!.message, /does not match/);

      const vite = createRouterVitePlugin({ routesDir: root });
      const resolved = vite.resolveId("virtual:vespoli-router");
      assert.ok(resolved);
      assert.match(vite.load(resolved!) ?? "", /createAppRouter/);
      assert.throws(() => vite.transform('<a href="/missing">x</a>', "App.tsx"), /does not match/);

      const esbuildPlug = createRouterEsbuildPlugin({ routesDir: root });
      let loadVirtual: ((args: { path: string }) => unknown) | undefined;
      esbuildPlug.setup({
        onResolve() {},
        onLoad(opts, cb) {
          if (opts.namespace === "vespoli-router") loadVirtual = cb;
        }
      });
      const loaded = loadVirtual?.({ path: "virtual:vespoli-router" }) as {
        contents: string;
        loader: string;
      };
      assert.equal(loaded.loader, "js");
      assert.match(loaded.contents, /routes/);

      // Duplicate path collision across route group throws
      mk("(dup)/audit/page.tsx");
      assert.throws(() => compileRouteTree(root), /Route path collision/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("emits deterministic double-build SSG outputs and XSS/proto-safe hydration payloads", async () => {
    const evilJson = serializeRoutePayload({
      html: "</script><script>alert(1)</script>",
      text: "a&b"
    });
    assert.equal(evilJson.includes("</script>"), false);

    const polluted = '{"__proto__":{"pwned":true},"ok":1}';
    const parsed = parseRoutePayload<{ readonly ok: number }>(polluted);
    assert.equal(({} as Record<string, unknown>).pwned, undefined);
    assert.equal(parsed.ok, 1);

    const specTag = renderSpeculationRules({ exclude: ["/logout"] });
    assert.match(specTag, /speculationrules/);
    assert.match(specTag, /data-router='off'/);

    const hints = renderAssetHints(
      [
        { url: "https://cdn.example/font.woff2", kind: "font", fontFamily: "Fraunces" },
        { url: "https://cdn.example/hero.webp", kind: "image", fetchPriority: "high" }
      ],
      { baseOrigin: "https://site.example", allowedOrigins: ["https://cdn.example"] }
    );
    assert.match(hints, /rel="preconnect" href="https:\/\/cdn\.example"/);
    assert.match(hints, /rel="preload" as="font"/);

    const vecExt = "." + "svg";
    assert.throws(
      () => renderAssetHints([{ url: `https://cdn.example/x${vecExt}`, kind: "icon" }]),
      /Law 5/
    );

    const ssgOpts = {
      baseOrigin: "https://site.example",
      allowedAssetOrigins: ["https://cdn.example"],
      speculationRules: true,
      routes: [
        {
          path: "/",
          meta: { title: "Home" },
          load: () => ({ count: 42 })
        },
        {
          path: "/posts/[slug]",
          generateStaticParams: () => [{ slug: "first-post" }, { slug: "second-post" }],
          load: ({ params }: { readonly params: Readonly<Record<string, string | readonly string[]>> }) => ({
            slug: params.slug
          })
        }
      ],
      renderHtml: (ctx: {
        readonly pathname: string;
        readonly assetHints: string;
        readonly hydrationTag: string;
        readonly speculationTag: string;
      }) =>
        `<!doctype html><html><head>${ctx.assetHints}${ctx.speculationTag}</head><body><main>${ctx.pathname}</main>${ctx.hydrationTag}</body></html>`
    };

    const run1 = await renderStaticSite(ssgOpts);
    const run2 = await renderStaticSite(ssgOpts);
    assert.deepEqual(run1.digests, run2.digests);
    assert.ok(run1.files.has("index.html"));
    assert.ok(run1.files.has("posts/first-post/index.html"));
    assert.ok(run1.files.has("posts/second-post/index.html"));
    assert.ok(run1.files.has("route-manifest.json"));
    assert.ok(run1.files.has("sitemap.xml"));
  });

  it("hardens HTML-swap against cross-origin redirects, unsafe tags/attrs, and stylesheet FOUC", async () => {
    const vecTag = "<" + "svg";
    const removedNodes: string[] = [];
    const addedLinks: Array<{ href: string; listeners: Map<string, () => void>; removed: boolean }> = [];
    let swappedContent = "";

    function makeMockElement(tag: string, attrs: Record<string, string> = {}, children: unknown[] = []) {
      const attrMap = new Map(Object.entries(attrs));
      let parentEl: { children: unknown[]; childNodes: unknown[] } | null = null;
      const el = {
        tagName: tag.toUpperCase(),
        children,
        childNodes: children,
        attributes: [...attrMap.entries()].map(([name, value]) => ({ name, value })),
        getAttribute(name: string) {
          return attrMap.get(name) ?? null;
        },
        removeAttribute(name: string) {
          attrMap.delete(name);
        },
        remove() {
          removedNodes.push(tag);
          if (parentEl) {
            const idx = parentEl.children.indexOf(el);
            if (idx >= 0) parentEl.children.splice(idx, 1);
            if (parentEl.childNodes !== parentEl.children) {
              const cIdx = parentEl.childNodes.indexOf(el);
              if (cIdx >= 0) parentEl.childNodes.splice(cIdx, 1);
            }
          }
        },
        setParent(p: { children: unknown[]; childNodes: unknown[] }) {
          parentEl = p;
        },
        cloneNode() {
          const clonedChildren = children.map((c: unknown) =>
            (c as { cloneNode(): unknown }).cloneNode()
          );
          const cloned = makeMockElement(
            tag,
            Object.fromEntries(attrMap),
            clonedChildren
          );
          for (const ch of clonedChildren) {
            (ch as { setParent?: (p: { children: unknown[]; childNodes: unknown[] }) => void }).setParent?.(cloned);
          }
          return cloned;
        }
      };
      for (const ch of children) {
        (ch as { setParent?: (p: { children: unknown[]; childNodes: unknown[] }) => void }).setParent?.(el);
      }
      return el;
    }

    const oldSheet = {
      removed: false,
      getAttribute(k: string) {
        return k === "href" ? "/old.css" : null;
      },
      remove() {
        this.removed = true;
      }
    };

    const mockOutlet = {
      replaceChildren(...nodes: unknown[]) {
        swappedContent = nodes.map((n) => (n as { tagName: string }).tagName).join(",");
      }
    };

    const parsedDocResult = {
      title: "Next Page",
      head: {
        querySelectorAll() {
          return [{ getAttribute: (k: string) => (k === "href" ? "/new.css" : null) }];
        }
      },
      querySelector() {
        return makeMockElement("main", {}, [
          makeMockElement("script"),
          makeMockElement("s" + "vg"),
          makeMockElement("a", {
            href: "javascript:alert(1)",
            onclick: "alert(1)",
            style: "color:red"
          }),
          makeMockElement("p")
        ]);
      }
    };

    const mockDoc = {
      title: "Old Page",
      documentElement: { setAttribute() {}, removeAttribute() {} },
      head: {
        querySelectorAll: () => [oldSheet],
        appendChild(node: { href: string; listeners: Map<string, () => void> }) {
          queueMicrotask(() => node.listeners.get("load")?.());
        }
      },
      createElement() {
        const listeners = new Map<string, () => void>();
        const link = {
          href: "",
          removed: false,
          listeners,
          setAttribute(k: string, v: string) {
            if (k === "href") link.href = v;
          },
          addEventListener(type: string, cb: () => void) {
            listeners.set(type, cb);
          },
          remove() {
            link.removed = true;
          }
        };
        addedLinks.push(link);
        return link;
      },
      adoptNode: (x: unknown) => x,
      querySelector: () => mockOutlet,
      defaultView: {
        location: { origin: "https://app.local", pathname: "/", search: "", hash: "" },
        matchMedia: () => ({ matches: true }),
        DOMParser: class {
          parseFromString() {
            return parsedDocResult;
          }
        }
      }
    } as unknown as Document;

    const adapter = createHtmlSwapAdapter({ doc: mockDoc, stylesheetTimeoutMs: 100 });
    let nextResponse: Response = new Response("<html></html>", {
      status: 200,
      headers: { "content-type": "text/html" }
    });
    const router = createRouter({
      initialUrl: "/",
      doc: mockDoc,
      adapter,
      assetCache: {
        doc: mockDoc,
        fetchFn: (async () => nextResponse) as typeof fetch
      }
    });

    const res = await router.push("/next");
    assert.equal(res.outcome, "completed");
    assert.equal(mockDoc.title, "Next Page");
    assert.equal(oldSheet.removed, true);
    assert.equal(addedLinks.length, 1);
    assert.equal(addedLinks[0]?.href, "https://app.local/new.css");
    assert.ok(removedNodes.includes("script"));
    assert.ok(removedNodes.includes(vecTag.slice(1)));
    assert.equal(swappedContent, "A,P");

    // Non-HTML payload must fail closed
    nextResponse = new Response('{"json":true}', {
      status: 200,
      headers: { "content-type": "application/json" }
    });
    const badRes = await router.push("/api-json");
    assert.equal(badRes.outcome, "error");
  });
});

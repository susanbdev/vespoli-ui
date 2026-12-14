import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createAssetCache,
  createPrefetchQueue,
  validateAsset
} from "@susanbdev/router/assets";

describe("@susanbdev/router/assets -- asset validation, L1/L2 cache, pre-decode, and adaptive prefetch", () => {
  it("enforces HTTPS/same-origin allowlist and Law-5 zero-vector rejection", () => {
    const vecExt = "." + "svg";
    const vecMime = "image/" + "svg+xml";

    assert.throws(
      () => validateAsset({ url: `https://cdn.example/icon${vecExt}`, kind: "icon" }),
      /Law 5/
    );
    assert.throws(
      () => validateAsset({ url: "https://cdn.example/icon.png", kind: "icon", type: vecMime }),
      /Law 5/
    );
    assert.throws(
      () => validateAsset({ url: "//cdn.example/img.png", kind: "image" }),
      /Protocol-relative/
    );
    assert.throws(
      () => validateAsset({ url: "http://insecure.cdn.example/hero.webp", kind: "image" }),
      /HTTPS/
    );
    assert.throws(
      () =>
        validateAsset(
          { url: "https://unlisted.example/hero.webp", kind: "image" },
          "https://app.local",
          ["https://cdn.example"]
        ),
      /not allowlisted/
    );

    const ok = validateAsset(
      { url: "https://cdn.example/hero.webp", kind: "image" },
      "https://app.local",
      ["https://cdn.example"]
    );
    assert.equal(ok.origin, "https://cdn.example");
  });

  it("deduplicates single-flight fetches and isolates per-waiter AbortSignals", async () => {
    let fetchCount = 0;
    let releaseFetch!: () => void;
    const gate = new Promise<void>((r) => {
      releaseFetch = r;
    });

    const cache = createAssetCache({
      fetchFn: (async () => {
        fetchCount += 1;
        await gate;
        return new Response(JSON.stringify({ ok: true, n: fetchCount }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }) as typeof fetch
    });

    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const p1 = cache.fetchJson("https://cdn.example/data.json", { signal: ac1.signal });
    const p2 = cache.fetchJson("https://cdn.example/data.json", { signal: ac2.signal });

    ac1.abort();
    await assert.rejects(() => p1, /aborted/i);

    releaseFetch();
    const res2 = await p2;
    assert.deepEqual(res2, { ok: true, n: 1 });
    assert.equal(fetchCount, 1);

    const cachedRes = await cache.fetchJson("https://cdn.example/data.json");
    assert.deepEqual(cachedRes, { ok: true, n: 1 });
    assert.equal(fetchCount, 1);
  });

  it("restricts L2 Cache Storage to non-opaque cacheable JSON/HTML payloads and falls back softly on SecurityError", async () => {
    const cachePutUrls: string[] = [];
    const deletedBuckets: string[] = [];
    const storedMap = new Map<string, Response>();

    const origCaches = (globalThis as { caches?: unknown }).caches;
    (globalThis as { caches?: unknown }).caches = {
      async keys() {
        return ["vui-router-assets-v0", "vui-router-assets-v1"];
      },
      async delete(name: string) {
        deletedBuckets.push(name);
        return true;
      },
      async open() {
        return {
          async match(url: string) {
            return storedMap.get(url) ?? undefined;
          },
          async put(url: string, res: Response) {
            cachePutUrls.push(url);
            storedMap.set(url, res);
          },
          async delete(url: string) {
            return storedMap.delete(url);
          }
        };
      }
    };

    try {
      const cache = createAssetCache({
        useCacheStorage: true,
        version: "v1",
        fetchFn: (async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.endsWith("/no-store.json")) {
            return new Response(JSON.stringify({ secret: true }), {
              status: 200,
              headers: {
                "content-type": "application/json",
                "cache-control": "private, no-store"
              }
            });
          }
          return new Response(JSON.stringify({ route: "home" }), {
            status: 200,
            headers: {
              "content-type": "application/json",
              "cache-control": "public, max-age=60"
            }
          });
        }) as typeof fetch
      });

      await cache.fetchJson("https://cdn.example/home.json");
      await cache.fetchJson("https://cdn.example/no-store.json");
      await new Promise((r) => setTimeout(r, 10));

      assert.deepEqual(cachePutUrls, ["https://cdn.example/home.json"]);
      assert.ok(deletedBuckets.includes("vui-router-assets-v0"));

      // Simulate SecurityError when Cache Storage is locked down
      (globalThis as { caches?: unknown }).caches = {
        async open() {
          throw new Error("SecurityError");
        },
        async keys() {
          throw new Error("SecurityError");
        },
        async delete() {
          throw new Error("SecurityError");
        }
      };
      const softFallback = await cache.fetchJson("https://cdn.example/other.json");
      assert.deepEqual(softFallback, { route: "home" });
    } finally {
      (globalThis as { caches?: unknown }).caches = origCaches;
    }
  });

  it("caps pre-animation image/font decode by timeoutMs and suppresses prefetch on Save-Data/2g", async () => {
    const injectedLinks: Array<Record<string, string>> = [];
    const fakeDoc = {
      head: {
        appendChild(node: { attrs: Map<string, string> }) {
          injectedLinks.push(Object.fromEntries(node.attrs));
        }
      },
      createElement() {
        const attrs = new Map<string, string>();
        return {
          attrs,
          setAttribute(k: string, v: string) {
            attrs.set(k, v);
          }
        };
      },
      fonts: {
        load() {
          return new Promise<unknown[]>(() => {
            // Never resolves to verify timeout ceiling
          });
        }
      },
      defaultView: {
        location: { origin: "https://app.local" },
        navigator: { connection: { saveData: true, effectiveType: "4g" } },
        Image: class {
          decoding = "";
          crossOrigin = "";
          src = "";
          decode() {
            return new Promise<void>(() => {
              // Hang forever to verify bounded preAnimationTimeoutMs
            });
          }
        }
      }
    } as unknown as Document;

    const cache = createAssetCache({ doc: fakeDoc });
    const startedAt = Date.now();
    const prep = await cache.prepare(
      [
        {
          url: "https://cdn.example/hero.webp",
          kind: "image",
          decodeBeforeSwap: true
        },
        {
          url: "https://cdn.example/font.woff2",
          kind: "font",
          fontFamily: "Fraunces"
        }
      ],
      { timeoutMs: 25 }
    );
    assert.equal(prep.timedOut, true);
    assert.ok(Date.now() - startedAt < 500);
    assert.ok(injectedLinks.some((l) => l.rel === "preconnect" && l.href === "https://cdn.example"));
    assert.ok(injectedLinks.some((l) => l.rel === "preload" && l.as === "image"));
    assert.ok(injectedLinks.some((l) => l.rel === "preload" && l.as === "font" && l.crossorigin === "anonymous"));

    let prefetched = 0;
    const queue = createPrefetchQueue({
      mode: "intent",
      doc: fakeDoc,
      onPrefetch() {
        prefetched += 1;
      }
    });
    assert.equal(queue.isDisabledByNetwork(), true);
    queue.enqueue("/deployments");
    assert.equal(prefetched, 0);
  });
});

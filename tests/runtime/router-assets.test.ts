import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createAssetCache,
  createPrefetchQueue,
  validateAsset
} from "../../packages/router/src/assets.ts";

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

    assert.throws(
      () => validateAsset({ url: "https://cdn.example/hero.webp", kind: "image" }),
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
      allowedOrigins: ["https://cdn.example"],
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
        allowedOrigins: ["https://cdn.example"],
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

      assert.equal(cachePutUrls.length, 1);
      assert.ok(cachePutUrls[0]!.includes("/__vui_cache__/json/"));
      assert.ok(cachePutUrls[0]!.includes(encodeURIComponent("https://cdn.example/home.json")));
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

    const cache = createAssetCache({
      doc: fakeDoc,
      allowedOrigins: ["https://cdn.example"]
    });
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

  it("blocks control chars, unsafe imageSrcset schemes, bad JSON redirects/CT, and clears aborted prefetches", async () => {
    assert.throws(
      () => validateAsset({ url: "/hero\n.png", kind: "image" }),
      /Control characters/
    );
    assert.throws(
      () =>
        validateAsset({
          url: "/hero.png",
          kind: "image",
          imageSrcset: "/ok.png 1x, javascript:alert(1) 2x"
        }),
      /Unsafe scheme/
    );
    assert.throws(
      () =>
        validateAsset({
          url: "/hero.png",
          kind: "image",
          imageSrcset: "/ok.png 1x, https://unlisted.example/evil.png 2x"
        }),
      /not allowlisted/
    );

    const badCtCache = createAssetCache({
      fetchFn: (async () =>
        new Response("<html>not json</html>", {
          status: 200,
          headers: { "content-type": "text/html" }
        })) as typeof fetch
    });
    await assert.rejects(() => badCtCache.fetchJson("/api/data.json"), /Expected JSON/);

    const badRedirectCache = createAssetCache({
      fetchFn: (async () => ({
        ok: true,
        status: 200,
        type: "basic",
        redirected: true,
        url: "https://evil.example/leak.json",
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => "{}"
      }) as unknown as Response) as typeof fetch
    });
    await assert.rejects(() => badRedirectCache.fetchJson("/api/data.json"), /not allowlisted/);

    const storedMap = new Map<string, Response>();
    const origCaches = (globalThis as { caches?: unknown }).caches;
    (globalThis as { caches?: unknown }).caches = {
      async keys() {
        return ["vui-router-assets-v1"];
      },
      async delete() {
        return true;
      },
      async open() {
        return {
          async match(k: string) {
            return storedMap.get(k);
          },
          async put(k: string, r: Response) {
            storedMap.set(k, r);
          },
          async delete(k: string) {
            return storedMap.delete(k);
          }
        };
      }
    };
    try {
      let jsonHits = 0;
      let htmlHits = 0;
      const dualCache = createAssetCache({
        useCacheStorage: true,
        defaultTtlMs: 25,
        fetchFn: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          const accept = (init?.headers as Record<string, string> | undefined)?.accept ?? "";
          if (accept === "application/json") {
            jsonHits += 1;
            return new Response(JSON.stringify({ kind: "json", jsonHits }), {
              status: 200,
              headers: { "content-type": "application/json", "cache-control": "max-age=60" }
            });
          }
          htmlHits += 1;
          return new Response("<main>html</main>", {
            status: 200,
            headers: { "content-type": "text/html", "cache-control": "max-age=60" }
          });
        }) as typeof fetch
      });
      const j = await dualCache.fetchJson("/same");
      const h = await dualCache.fetchHtml("/same");
      assert.deepEqual(j, { kind: "json", jsonHits: 1 });
      assert.equal(h.html, "<main>html</main>");
      assert.equal(htmlHits, 1);

      await new Promise((r) => setTimeout(r, 35));
      const j2 = await dualCache.fetchJson("/same");
      assert.deepEqual(j2, { kind: "json", jsonHits: 2 });
    } finally {
      (globalThis as { caches?: unknown }).caches = origCaches;
    }

    let abortedCalls = 0;
    let ranCount = 0;
    let resolvePending!: () => void;
    const gate = new Promise<void>((r) => {
      resolvePending = r;
    });
    const queue = createPrefetchQueue({
      mode: "intent",
      dwellMs: 0,
      onPrefetch(_href, _el, signal) {
        ranCount += 1;
        signal.addEventListener("abort", () => {
          abortedCalls += 1;
          resolvePending();
        });
        return ranCount === 1 ? gate : Promise.resolve();
      }
    });
    queue.enqueue("/next");
    queue.setActiveNavigation(true);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(abortedCalls, 1);
    queue.setActiveNavigation(false);
    queue.enqueue("/next");
    assert.equal(ranCount, 2);

    // Single-flight late abort cleanup must not evict an overlapping newer request
    let overlapCalls = 0;
    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: (val: Response) => void;
    let markFetch1Entered!: () => void;
    let markFetch2Entered!: () => void;
    const fetch1Entered = new Promise<void>((r) => {
      markFetch1Entered = r;
    });
    const fetch2Entered = new Promise<void>((r) => {
      markFetch2Entered = r;
    });
    const overlapCache = createAssetCache({
      fetchFn: (async () => {
        overlapCalls += 1;
        const call = overlapCalls;
        if (call === 1) {
          markFetch1Entered();
          return new Promise<Response>((_res, rej) => {
            rejectFirst = rej;
          });
        }
        markFetch2Entered();
        return new Promise<Response>((res) => {
          resolveSecond = res;
        });
      }) as typeof fetch
    });
    const acFirst = new AbortController();
    const pOne = overlapCache.fetchJson("/overlap.json", { signal: acFirst.signal });
    const pOneCheck = assert.rejects(() => pOne, /aborted/i);
    await fetch1Entered;
    acFirst.abort();
    const pTwo = overlapCache.fetchJson("/overlap.json");
    await fetch2Entered;
    rejectFirst(new Error("late-abort"));
    await new Promise((r) => setTimeout(r, 5));
    const pThree = overlapCache.fetchJson("/overlap.json");
    resolveSecond(
      new Response(JSON.stringify({ v: 2 }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    await pOneCheck;
    assert.deepEqual(await pTwo, { v: 2 });
    assert.deepEqual(await pThree, { v: 2 });
    assert.equal(overlapCalls, 2);

    // fetchJson rejects deeply nested payloads before V8 JSON parser recursion overflow
    const deepJson = "[".repeat(15_000) + "1" + "]".repeat(15_000);
    const deepCache = createAssetCache({
      fetchFn: (async () =>
        new Response(deepJson, {
          status: 200,
          headers: { "content-type": "application/json" }
        })) as typeof fetch
    });
    await assert.rejects(() => deepCache.fetchJson("/deep.json"), /nesting depth/);

    // fetchJson enforces UTF-8 byte ceiling (3-byte chars < MAX_JSON_BYTES in UTF-16 length)
    const multiByteBody = JSON.stringify({ s: "\u20ac".repeat(1_400_000) });
    assert.ok(multiByteBody.length < 4 * 1024 * 1024);
    const bigUtf8Cache = createAssetCache({
      fetchFn: (async () =>
        new Response(multiByteBody, {
          status: 200,
          headers: { "content-type": "application/json" }
        })) as typeof fetch
    });
    await assert.rejects(() => bigUtf8Cache.fetchJson("/utf8.json"), /size ceiling/);
  });
});

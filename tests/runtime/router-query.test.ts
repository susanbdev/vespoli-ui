import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createQueryBatcher,
  formatQuery,
  mergeQuery,
  parseQuery,
  q
} from "../../packages/router/src/query.ts";

describe("@susanbdev/router/query -- typed query codecs and microtask batching", () => {
  const FilterSchema = {
    page: q.integer().min(1).default(1),
    ratio: q.number().min(0).max(1).optional(),
    sort: q.enum(["newest", "oldest"] as const).default("newest"),
    tags: q.array(q.string(), { format: "comma" }).default([]),
    dense: q.boolean().default(false),
    since: q.date().optional(),
    meta: q
      .json<{ readonly ok: boolean }>(
        (v): v is { readonly ok: boolean } =>
          Boolean(v && typeof v === "object" && "ok" in v),
        { maxBytes: 256, maxDepth: 4 }
      )
      .optional()
  };

  it("parses valid query params and rejects NaN, Infinity, whitespace, and malformed dates", () => {
    const parsed = parseQuery(
      "?page=3&ratio=0.5&sort=oldest&tags=alpha,beta&dense=1&since=2026-12-01T00:00:00.000Z&meta=%7B%22ok%22%3Atrue%7D",
      FilterSchema
    );
    assert.equal(parsed.page, 3);
    assert.equal(parsed.ratio, 0.5);
    assert.equal(parsed.sort, "oldest");
    assert.deepEqual(parsed.tags, ["alpha", "beta"]);
    assert.equal(parsed.dense, true);
    assert.equal(parsed.since?.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.deepEqual(parsed.meta, { ok: true });

    const fallback = parseQuery(
      "?page=&ratio=NaN&ratio=Infinity&since=12345&sort=hacked&dense=maybe",
      FilterSchema
    );
    assert.equal(fallback.page, 1);
    assert.equal(fallback.ratio, undefined);
    assert.equal(fallback.since, undefined);
    assert.equal(fallback.sort, "newest");
    assert.equal(fallback.dense, false);
  });

  it("blocks prototype pollution, enforces JSON byte/depth caps, and preserves unmanaged params", () => {
    const evilPayload = encodeURIComponent(
      '{"__proto__":{"polluted":true},"constructor":{"x":1},"ok":true}'
    );
    const parsed = parseQuery(`?meta=${evilPayload}`, FilterSchema);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.hasOwn(parsed.meta ?? {}, "__proto__"), false);
    assert.equal(Object.hasOwn(parsed.meta ?? {}, "constructor"), false);
    assert.equal(parsed.meta?.ok, true);

    const tooDeep = encodeURIComponent('{"a":{"b":{"c":{"d":{"e":{"ok":true}}}}},"ok":true}');
    assert.equal(parseQuery(`?meta=${tooDeep}`, FilterSchema).meta, undefined);

    const tooBig = encodeURIComponent(`{"ok":true,"pad":"${"x".repeat(300)}"}`);
    assert.equal(parseQuery(`?meta=${tooBig}`, FilterSchema).meta, undefined);

    const formatted = formatQuery(
      { page: 1, sort: "oldest", dense: true },
      FilterSchema,
      { omitDefaults: true }
    );
    assert.equal(formatted, "?dense=true&sort=oldest");

    const merged = mergeQuery(
      "?utm_source=github&page=2&sort=newest",
      { page: 1, dense: true },
      FilterSchema
    );
    assert.equal(merged.changed, true);
    assert.equal(merged.search, "?dense=true&utm_source=github");

    const noop = mergeQuery("?dense=true&utm_source=github", { dense: true }, FilterSchema);
    assert.equal(noop.changed, false);
  });

  it("batches synchronous updates in one microtask defaulting to replace and scroll false", async () => {
    const commits: Array<{
      readonly patch: Record<string, unknown>;
      readonly history: string;
      readonly scroll: boolean;
    }> = [];

    const batcher = createQueryBatcher<typeof FilterSchema>((patch, opts) => {
      commits.push({
        patch: { ...patch },
        history: opts.history,
        scroll: opts.scroll
      });
    });

    const p1 = batcher.enqueue({ page: 4 });
    const p2 = batcher.enqueue({ sort: "oldest" });
    const p3 = batcher.enqueue({ dense: true });
    await Promise.all([p1, p2, p3]);

    assert.equal(commits.length, 1);
    assert.deepEqual(commits[0], {
      patch: { page: 4, sort: "oldest", dense: true },
      history: "replace",
      scroll: false
    });
  });

  it("rejects calendar rollover in q.date, counts UTF-8 bytes in q.json, settles clear() waiters, and serializes flush()", async () => {
    const DateSchema = {
      day: q.date().optional(),
      payload: q.json<Record<string, unknown>>(undefined, { maxBytes: 24 }).optional()
    };

    // Feb 31 must not roll over into March 3
    assert.equal(parseQuery("?day=2026-02-31", DateSchema).day, undefined);
    const validFeb = parseQuery("?day=2026-02-28", DateSchema).day;
    assert.ok(validFeb instanceof Date);
    assert.equal(validFeb.getUTCMonth(), 1);
    assert.equal(validFeb.getUTCDate(), 28);

    // 4-byte emoji exceeds 24 UTF-8 bytes even if string length < 24
    const multiByte = encodeURIComponent(JSON.stringify({ k: "\u{1F680}".repeat(5) }));
    assert.equal(parseQuery(`?payload=${multiByte}`, DateSchema).payload, undefined);

    const Schema = { page: q.integer().default(1) };
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    let callCount = 0;

    const batcher = createQueryBatcher<typeof Schema>(async (patch) => {
      callCount += 1;
      const n = callCount;
      order.push(`start:${n}:${patch.page}`);
      if (n === 1) await firstGate;
      order.push(`end:${n}:${patch.page}`);
    });

    const clearedPromise = batcher.enqueue({ page: 9 });
    batcher.clear();
    await clearedPromise;
    assert.equal(callCount, 0);

    const flush1 = batcher.enqueue({ page: 2 });
    const pFlush1 = batcher.flush();
    const flush2 = batcher.enqueue({ page: 3 });
    const pFlush2 = batcher.flush();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(order, ["start:1:2"]);
    releaseFirst();
    await Promise.all([flush1, pFlush1, flush2, pFlush2]);
    assert.deepEqual(order, ["start:1:2", "end:1:2", "start:2:3", "end:2:3"]);
  });
});

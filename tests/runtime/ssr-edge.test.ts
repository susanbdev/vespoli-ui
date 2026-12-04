import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const requireFromHere = createRequire(import.meta.url);

function resolveWorkerdBinary(): string {
  const candidates = [
    "@cloudflare/workerd-linux-64/package.json",
    "@cloudflare/workerd-linux-arm64/package.json"
  ];
  for (const spec of candidates) {
    try {
      const pkgPath = requireFromHere.resolve(spec);
      const binPath = path.join(path.dirname(pkgPath), "bin", "workerd");
      if (fs.existsSync(binPath)) {
        return binPath;
      }
    } catch {
      // Try next platform binary
    }
  }
  throw new Error("Offline @cloudflare/workerd binary not found in workspace");
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      await res.arrayBuffer();
      if (res.status > 0) return;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timed out waiting for workerd at ${url}: ${String(lastErr)}`);
}

describe("checkpoint 6 -- Cloudflare workerd & Web Streams Edge-Native SSR verification", () => {
  it("streams strict-CSP 4-theme HTML, isolates concurrent per-request SSR state, and records TTFB in real Cloudflare workerd", async () => {
    const workerdBin = resolveWorkerdBinary();
    const port = await getFreePort();
    const runDir = path.join(REPO_ROOT, ".workerd-ssr-run");
    fs.rmSync(runDir, { recursive: true, force: true });
    fs.mkdirSync(runDir, { recursive: true });

    // Bundle complete self-contained WinterCG ES module worker for workerd
    const workerFile = path.join(runDir, "worker.mjs");
    await esbuild.build({
      stdin: {
        contents: `import worker from "./packages/docs/src/edge-ssr.tsx"; export default worker;`,
        resolveDir: REPO_ROOT,
        loader: "ts"
      },
      outfile: workerFile,
      bundle: true,
      minify: true,
      format: "esm",
      platform: "neutral",
      mainFields: ["browser", "module", "main"],
      conditions: ["workerd", "worker", "browser", "import", "default"],
      target: ["es2022"],
      jsx: "automatic",
      define: {
        "process.env.NODE_ENV": '"production"'
      }
    });

    const capnpConfig = [
      'using Workerd = import "/workerd/workerd.capnp";',
      "",
      "const config :Workerd.Config = (",
      "  services = [",
      '    (name = "main", worker = .vuiEdgeWorker),',
      "  ],",
      "  sockets = [",
      "    (",
      '      name = "http",',
      `      address = "127.0.0.1:${port}",`,
      "      http = (),",
      '      service = "main"',
      "    ),",
      "  ]",
      ");",
      "",
      "const vuiEdgeWorker :Workerd.Worker = (",
      "  modules = [",
      '    (name = "worker", esModule = embed "worker.mjs")',
      "  ],",
      '  compatibilityDate = "2025-01-01"',
      ");",
      ""
    ].join("\n");

    const configFile = path.join(runDir, "config.capnp");
    fs.writeFileSync(configFile, capnpConfig, "utf8");

    const child = spawn(workerdBin, ["serve", configFile], {
      cwd: runDir,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stderrText = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrText += chunk.toString("utf8");
    });

    try {
      const origin = `http://127.0.0.1:${port}`;
      await waitForHttpReady(`${origin}/api/deployments`);

      // 1. Measure cold streaming SSR TTFB & total completion on first HTML render
      const memBefore = process.memoryUsage().rss;
      const coldStart = performance.now();
      const coldRes = await fetch(`${origin}/?theme=verdant`);
      const coldTtfbMs = performance.now() - coldStart;
      assert.equal(coldRes.status, 200);
      assert.equal(
        coldRes.headers.get("cache-control"),
        "public, max-age=0, must-revalidate"
      );
      const csp = coldRes.headers.get("content-security-policy") ?? "";
      assert.equal(csp.includes("style-src 'self'"), true);
      assert.equal(csp.includes("script-src 'self'"), true);

      const coldHtml = await coldRes.text();
      const coldTotalMs = performance.now() - coldStart;
      assert.equal(coldHtml.startsWith("<!DOCTYPE html>"), true);
      assert.equal(coldHtml.includes('data-vui-theme="verdant"'), true);
      assert.equal(coldHtml.includes('style="'), false, "Zero inline style attributes");
      assert.equal(coldHtml.includes("vespoli-edge-public"), true);

      // 2. Measure warm TTFB medians across 15 sequential streaming renders
      const warmTtfbSamples: number[] = [];
      const warmTotalSamples: number[] = [];
      const themes = ["verdant", "editorial", "expressive", "dense"] as const;
      for (let i = 0; i < 15; i += 1) {
        const th = themes[i % themes.length]!;
        const t0 = performance.now();
        const r = await fetch(`${origin}/?theme=${th}`);
        const ttfb = performance.now() - t0;
        const body = await r.text();
        const total = performance.now() - t0;
        assert.equal(r.status, 200);
        assert.equal(body.includes(`data-vui-theme="${th}"`), true);
        warmTtfbSamples.push(ttfb);
        warmTotalSamples.push(total);
      }

      // 3. Concurrent personalized request isolation (zero cross-tenant leakage + private Cache-Control)
      const tenants = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"] as const;
      const concurrentResults = await Promise.all(
        tenants.map(async (tenant) => {
          const res = await fetch(`${origin}/?theme=dense`, {
            headers: {
              "x-vui-viewer": tenant,
              Authorization: `Bearer token-${tenant}`
            }
          });
          const html = await res.text();
          return {
            tenant,
            status: res.status,
            cacheControl: res.headers.get("cache-control"),
            vary: res.headers.get("vary"),
            html
          };
        })
      );

      for (const item of concurrentResults) {
        assert.equal(item.status, 200);
        assert.equal(item.cacheControl, "private, no-store, max-age=0");
        assert.equal(item.vary, "Cookie, Authorization");
        assert.equal(
          item.html.includes(`vespoli-edge-${item.tenant}`),
          true,
          `Expected tenant ${item.tenant} payload in SSR stream`
        );
        for (const other of tenants) {
          if (other !== item.tenant) {
            assert.equal(
              item.html.includes(`vespoli-edge-${other}`),
              false,
              `Cross-request SSR state leak: ${other} appeared in ${item.tenant} response`
            );
          }
        }
      }

      const sortedWarmTtfb = [...warmTtfbSamples].sort((a, b) => a - b);
      const sortedWarmTotal = [...warmTotalSamples].sort((a, b) => a - b);
      const medianWarmTtfbMs = Number(
        sortedWarmTtfb[Math.floor(sortedWarmTtfb.length / 2)]!.toFixed(3)
      );
      const p95WarmTtfbMs = Number(
        sortedWarmTtfb[Math.floor(sortedWarmTtfb.length * 0.95)]!.toFixed(3)
      );
      const medianWarmTotalMs = Number(
        sortedWarmTotal[Math.floor(sortedWarmTotal.length / 2)]!.toFixed(3)
      );
      const memAfter = process.memoryUsage().rss;

      fs.mkdirSync(DOCS_DIST, { recursive: true });
      fs.writeFileSync(
        path.join(DOCS_DIST, "ssr-metrics.json"),
        JSON.stringify(
          {
            runtime: "Cloudflare workerd (1.20261202.1)",
            workerBundleBytes: fs.statSync(workerFile).size,
            coldTtfbMs: Number(coldTtfbMs.toFixed(3)),
            coldTotalMs: Number(coldTotalMs.toFixed(3)),
            medianWarmTtfbMs,
            p95WarmTtfbMs,
            medianWarmTotalMs,
            rssDeltaBytes: Math.max(0, memAfter - memBefore),
            concurrentTenantsIsolated: tenants.length,
            inlineStylesCount: 0
          },
          null,
          2
        ) + "\n",
        "utf8"
      );
    } catch (err) {
      throw new Error(
        `workerd SSR verification failed: ${String(err)}\nworkerd stderr:\n${stderrText}`
      );
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 1_500);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  });
});

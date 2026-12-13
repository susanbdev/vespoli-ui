import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";

const budgets = JSON.parse(readFileSync("bench/budgets.json", "utf8"));
const bundle = async options => (await build({
  write: false, platform: "browser", format: "esm", bundle: true, minify: true,
  define: { "process.env.NODE_ENV": '"production"' }, ...options
})).outputFiles[0].contents;
const worker = await bundle({ entryPoints: ["packages/docs/src/site/canvas-worker.mjs"] });
const app = await bundle({ stdin: { resolveDir: process.cwd(), contents: `
  import { createElement as h, Profiler } from "react";
  import { createRoot } from "react-dom/profiling";
  import { appendSamples, CanvasStage, connectCanvas, createRingBuffer } from "vespoli-ui/canvas";
  let commits = 0;
  const frames = [];
  const stream = createRingBuffer(100000);
  const sample = phase => appendSamples(stream, Float32Array.from({ length: 100000 },
    (_, i) => 50 + 35 * Math.sin(i / 1200 + phase)));
  const worker = new Worker("/worker.mjs", { type: "module" });
  worker.onmessage = ({ data }) => {
    if (data.type !== "complete" || data.points !== 100000) throw Error("Invalid window");
    const canvas = document.querySelector("canvas");
    if (frames.length === 0) window.mountCommits = commits;
    frames.push(data.times);
    if (frames.length <= 11) {
      connectCanvas(canvas, { buffer: sample(frames.length) });
    } else {
      window.result = { frames, mount: window.mountCommits, commits: commits - window.mountCommits };
    }
  };
  createRoot(document.querySelector("main")).render(h(Profiler, {
    id: "render", onRender: () => { commits++; }
  }, h(CanvasStage, { width: 1000, height: 220, worker, buffer: sample(0), "aria-label": "Load" })));
` } });
const assets = new Map([["/worker.mjs", worker], ["/app.mjs", app],
  ["/", '<!doctype html><main></main><script type="module" src="/app.mjs"></script>']]);
const server = createServer(({ url }, response) => {
  response.writeHead(assets.has(url) ? 200 : 404, {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; worker-src 'self'",
    "Content-Type": url === "/" ? "text/html" : "text/javascript"
  }).end(assets.get(url));
});
await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
let browser;
try {
  const executablePath = ["/usr/bin/google-chrome", "/usr/bin/chromium", chromium.executablePath()].find(existsSync);
  browser = await chromium.launch({ executablePath });
  const page = await browser.newPage();
  page.on("pageerror", error => console.error(error.message));
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForFunction(() => window.result, undefined, { timeout: 20000 });
  const { frames, mount, commits } = await page.evaluate(() => window.result);
  assert.equal(mount, 1, "The profiling build must observe the mount");
  assert.equal(commits, budgets.canvas100kTransitionReactCommits);
  assert.equal(frames.shift().length, 1);
  const warmup = frames.shift();
  assert.ok(warmup.length > 1);
  const intervals = [];
  for (const times of frames) {
    assert.ok(times.at(-1) - times[0] >= 120 && times.at(-2) - times[0] < 120);
    for (let i = 1; i < times.length; i++) intervals.push(times[i] - times[i - 1]);
  }
  const fps = intervals.length * 1000 / intervals.reduce((a, b) => a + b, 0);
  const pixels = await page.evaluate(async () => {
    const copy = new OffscreenCanvas(1000, 220).getContext("2d");
    copy.drawImage(document.querySelector("canvas"), 0, 0);
    return copy.getImageData(0, 0, 1000, 220).data.filter((a, i) => i % 4 === 3 && a > 0).length;
  });
  assert.ok(pixels >= 1000, "Expected visible column data after worker transfer");
  console.log({ chromium: browser.version(), transitions: frames.length, mount, commits, pixels,
    intervals: intervals.length, maximumIntervalMs: Math.max(...intervals), workerDrawFps: fps });
  assert.ok(fps >= budgets.canvas100kMinFps, "Measured worker draw rate below the release requirement");
} finally {
  await browser?.close();
  server.close();
}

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
// Measure a worker clock with an equally sized transferred canvas and no
// drawing. The baseline is diagnostic only. It never scales the 60 Hz gate.
const clock = `
  self.onmessage = ({data: canvas}) => {
    if (canvas.width !== 1000 || canvas.height !== 220) throw Error("Invalid baseline");
    const frames = [[]];
    function tick(time) {
      const times = frames.at(-1);
      times.push(time);
      if (time - times[0] >= 120) {
        if (frames.length === 11) return self.postMessage(frames);
        frames.push([]);
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };`;
const app = await bundle({ stdin: { resolveDir: process.cwd(), contents: `
  import { createElement as h, Profiler } from "react";
  import { createRoot } from "react-dom/profiling";
  import { appendSamples, CanvasStage, connectCanvas, createRingBuffer } from "@susanbdev/ui/canvas";
  const baseline = await new Promise((resolve, reject) => {
    const clock = new Worker("/clock.mjs", { type: "module" });
    const canvas = document.querySelector("canvas");
    const target = canvas.transferControlToOffscreen();
    clock.onmessage = ({data}) => { clock.terminate(); canvas.remove(); resolve(data); };
    clock.onerror = () => reject(Error("Baseline failed"));
    clock.postMessage(target, [target]);
  });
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
      window.result = { baseline, frames, mount: window.mountCommits, commits: commits - window.mountCommits };
    }
  };
  createRoot(document.querySelector("main")).render(h(Profiler, {
    id: "render", onRender: () => { commits++; }
  }, h(CanvasStage, { width: 1000, height: 220, worker, buffer: sample(0), "aria-label": "Load" })));
` } });
const assets = new Map([["/clock.mjs", clock], ["/worker.mjs", worker], ["/app.mjs", app],
  ["/", '<!doctype html><canvas width="1000" height="220"></canvas><main></main><script type="module" src="/app.mjs"></script>']]);
const server = createServer(({ url }, response) => {
  response.writeHead(assets.has(url) ? 200 : 404, {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; worker-src 'self'",
    "Content-Type": url === "/" ? "text/html" : "text/javascript"
  }).end(assets.get(url));
});
await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
function measureCadence([warmup, ...frames]) {
  assert.ok(warmup.length > 1);
  assert.equal(frames.length, 10);
  const intervals = [];
  for (const times of frames) {
    assert.ok(times.at(-1) - times[0] >= 120 && times.at(-2) - times[0] < 120);
    for (let i = 1; i < times.length; i++) intervals.push(times[i] - times[i - 1]);
  }
  assert.ok(intervals.every(value => Number.isFinite(value) && value > 0));
  const durationMs = intervals.reduce((a, b) => a + b, 0);
  return { intervals: intervals.length, durationMs, maximumIntervalMs: Math.max(...intervals),
    fps: intervals.length * 1000 / durationMs };
}

function countPixels() {
  const copy = new OffscreenCanvas(1000, 220).getContext("2d");
  copy.drawImage(document.querySelector("canvas"), 0, 0);
  return copy.getImageData(0, 0, 1000, 220).data.filter((a, i) => i % 4 === 3 && a > 0).length;
}

function summarize({ baseline, frames: [initial, ...draws], mount, commits, pixels }) {
  assert.equal(initial.length, 1);
  return { mount, commits, pixels, baseline: measureCadence(baseline), workerDraws: measureCadence(draws) };
}

const headed = process.argv.includes("--headed");
let browser;
try {
  const executablePath = ["/usr/bin/google-chrome", "/usr/bin/chromium", chromium.executablePath()].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: !headed });
  const results = [];
  for (let trial = 1; trial <= 5; trial++) {
    const page = await browser.newPage();
    page.on("pageerror", error => console.error(error.message));
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.waitForFunction(() => window.result, undefined, { timeout: 20000 });
    const record = await page.evaluate(() => window.result);
    record.pixels = await page.evaluate(countPixels);
    console.log(JSON.stringify({ trial, chromium: browser.version(), headed, ...record }));
    results.push(summarize(record));
    await page.close();
  }
  console.log(JSON.stringify({ results, displayedFrames: null }));
  for (const { mount, commits, pixels, workerDraws } of results) {
    assert.equal(mount, 1, "The profiling build must observe the mount");
    assert.equal(commits, budgets.canvas100kTransitionReactCommits);
    assert.ok(pixels >= 1000, "Expected visible column data after worker transfer");
    assert.ok(workerDraws.fps >= budgets.canvas100kMinFps, "Measured worker draw rate below the release requirement");
  }
} finally {
  await browser?.close();
  server.close();
}

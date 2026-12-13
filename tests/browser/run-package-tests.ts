import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";
import type { FontManifestDoc } from "../../packages/styled-compiler/src/manifests.ts";

const root = path.resolve(import.meta.dirname, "../..");
const compat = process.argv.includes("--preact");
const development = process.argv.includes("--development");
const compatDir = path.join(root, "dist", "browser-compat");
const hostRequire = createRequire(import.meta.url);
const renderer = compat
  ? `Preact ${createRequire(path.join(compatDir, "package.json"))("preact/package.json").version} compat`
  : `React ${hostRequire("react/package.json").version}`;

function unpack(dir: string, workspace: string) {
  const destination = path.join(dir, workspace);
  fs.mkdirSync(destination);
  const [pack] = JSON.parse(execFileSync("npm", [
    "pack", "--offline", "--ignore-scripts", "--json", "--cache", path.join(dir, "npm-cache"),
    "--pack-destination", dir, path.join(root, "packages", workspace)
  ], { encoding: "utf8" })) as [{ filename: string }];
  const archive = path.join(dir, pack.filename);
  const sha256 = hash("sha256", fs.readFileSync(archive));
  execFileSync("tar", ["-xzf", archive, "-C", destination]);
  const resolve = createRequire(path.join(destination, "package", "package.json")).resolve;
  return { resolve, sha256 };
}

const scratch = fs.mkdtempSync(path.join(root, "dist", "browser-package-"));
let server: http.Server | undefined;
let browser: Browser | undefined;
try {
  const ui = unpack(scratch, "ui");
  const lifecycle = unpack(scratch, "lifecycle");
  const { outputFiles: [bundle] } = await build({
    absWorkingDir: compat ? compatDir : root,
    entryPoints: [path.join(import.meta.dirname, "package-fixture.tsx")],
    bundle: true,
    minify: !development,
    write: false,
    format: "esm",
    target: "es2023",
    jsx: "automatic",
    tsconfigRaw: {},
    define: { "process.env.NODE_ENV": JSON.stringify(development ? "development" : "production") },
    alias: compat ? {
      react: "preact/compat",
      "react/jsx-runtime": "preact/jsx-runtime",
      "react-dom/client": "preact/compat/client"
    } : undefined,
    plugins: [{
      name: "packed-exports",
      setup(builder) {
        builder.onResolve({ filter: /^@susanbdev\/ui($|\/)/ }, ({ path }) => ({ path: ui.resolve(path) }));
        builder.onResolve({ filter: /^@susanbdev\/lifecycle($|\/)/ }, ({ path }) => ({ path: lifecycle.resolve(path) }));
      }
    }]
  });
  assert.ok(bundle);
  const { fonts } = JSON.parse(fs.readFileSync(ui.resolve("@susanbdev/ui/font-manifest.json"), "utf8")) as FontManifestDoc;
  assert.deepEqual(fonts.map(({ id }) => id), ["vui-glyphs", "instrument-sans-latin", "fraunces-latin"]);
  assert.equal(new Set(fonts.map(({ sha256 }) => sha256)).size, fonts.length);
  const [glyph] = fonts;
  assert.ok(glyph && !glyph.optional && glyph.bytes < 2048);
  const assets = new Map<string, { content: string | Buffer | Uint8Array; mime: string }>();
  function serve(path: string, content: string | Buffer | Uint8Array, mime: string): void {
    assets.set(path, { content, mime });
  }
  serve("/styles.css", fs.readFileSync(ui.resolve("@susanbdev/ui/styles.css")), "text/css");
  for (const font of fonts) {
    const binary = fs.readFileSync(ui.resolve(`@susanbdev/ui/fonts/${font.fileName}`));
    assert.equal(binary.length, font.bytes);
    assert.equal(hash("sha256", binary), font.sha256);
    const notice = fs.readFileSync(ui.resolve(`@susanbdev/ui/${font.licenseNoticeFile}`), "utf8");
    assert.ok(notice.includes(font.family));
    serve(`/fonts/${font.fileName}`, binary, "font/woff2");
  }
  for (const name of ["fonts-instrument-sans", "fonts-fraunces"]) {
    serve(`/css/${name}.css`, fs.readFileSync(ui.resolve(`@susanbdev/ui/css/${name}.css`)), "text/css");
  }
  serve("/fixture.js", bundle.contents, "text/javascript");
  serve("/axe.js", fs.readFileSync(hostRequire.resolve("axe-core")), "text/javascript");
  serve("/canvas-worker.js", `
    let context;
    self.onmessage = ({ data }) => {
      if (data.type === "init") context = data.canvas.getContext("2d");
      if (data.type === "data") {
        context.fillRect(0, 0, data.samples[0], 1);
        self.postMessage(data.samples.length + ":" + context.getImageData(0, 0, 1, 1).data[3]);
      }
    };
  `, "text/javascript");
  serve("/", `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>VUI package</title>
    <link rel="stylesheet" href="/styles.css">
    <link rel="stylesheet" href="/css/fonts-instrument-sans.css">
    <link rel="stylesheet" href="/css/fonts-fraunces.css"></head>
    <body><main></main><script type="module" src="/fixture.js"></script></body></html>`, "text/html");

  server = http.createServer((request, response) => {
    const asset = assets.get(request.url ?? "/");
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": asset.mime,
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; worker-src 'self'"
    }).end(asset.content);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const executablePath = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
    "/usr/bin/chromium-browser", chromium.executablePath()].find((file) => fs.existsSync(file));
  assert.ok(executablePath, "Chromium is required to verify the packaged fonts and renderer");
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /decode downloaded font|OTS parsing error/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", ({ violatedDirective }) => {
      throw new Error(`CSP blocked ${violatedDirective}`);
    });
  });
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  await page.waitForFunction(() => window.vuiFixture && document.documentElement.dataset.canvas === "3:255");

  const fontEvidence = await page.evaluate(async () => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    function raster(font: string, content: string) {
      ctx.font = font;
      ctx.clearRect(0, 0, 300, 150);
      ctx.fillText(content, 5, 100);
      return {
        pixels: ctx.canvas.toDataURL(),
        advance: ctx.measureText(content).width,
        ink: ctx.measureText(content).actualBoundingBoxRight
      };
    }
    const icons = Array.from(document.querySelectorAll<HTMLElement>("[data-glyph=font]"));
    const text = icons.map(({ textContent }) => textContent).join("");
    const glyphFaces = await document.fonts.load('64px "vui-glyphs"', text);
    const rendered = icons.map((icon) => {
      const char = icon.textContent!;
      const glyph = raster('64px "vui-glyphs", monospace', char);
      return {
        name: icon.dataset.icon,
        codePoint: char.codePointAt(0),
        family: getComputedStyle(icon).fontFamily,
        fallback: glyph.pixels === raster("64px monospace", char).pixels,
        advance: glyph.advance,
        ink: glyph.ink,
        pixels: glyph.pixels
      };
    });
    const sample = "Font Aa09";
    const prose = [];
    for (const family of ["Instrument Sans", "Fraunces"]) {
      const faces = await document.fonts.load(`700 36px "${family}"`, sample);
      const normal = raster(`400 36px "${family}", monospace`, sample);
      const bold = raster(`700 36px "${family}", monospace`, sample);
      prose.push({
        family,
        loaded: faces.length === 1 && faces[0]!.status === "loaded",
        variable: normal.pixels !== bold.pixels,
        fallback: bold.pixels === raster("700 36px monospace", sample).pixels
      });
    }
    return {
      loaded: glyphFaces.length === 1 && glyphFaces[0]!.status === "loaded",
      distinct: new Set(rendered.map(({ pixels }) => pixels)).size,
      glyphs: rendered.map(({ pixels, ...glyph }) => glyph),
      prose
    };
  });
  assert.ok(fontEvidence.loaded);
  assert.equal(fontEvidence.distinct, 8);
  assert.deepEqual(fontEvidence.glyphs.map(({ name }) => name),
    ["shield", "branch", "lock", "merkle", "commit", "snapshot", "alert", "terminal"]);
  for (const [index, glyph] of fontEvidence.glyphs.entries()) {
    assert.equal(glyph.codePoint, 0xe001 + index);
    assert.match(glyph.family, /vui-glyphs/);
    assert.ok(!glyph.fallback && glyph.ink > 30 && Math.abs(glyph.advance - 64) < 0.1, glyph.name);
  }
  assert.deepEqual(fontEvidence.prose, ["Instrument Sans", "Fraunces"].map((family) => ({
    family, loaded: true, variable: true, fallback: false
  })));

  await page.getByRole("button", { name: "Open inspection" }).click();
  await page.locator("dialog:modal").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog:modal").waitFor({ state: "hidden" });
  await page.addScriptTag({ url: "/axe.js" });
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as { axe: typeof import("axe-core") };
    const result = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] });
    return result.violations.map(({ id }) => id);
  });
  assert.deepEqual(violations, []);
  assert.equal(await page.locator("[style],style").count(), 0);

  await page.evaluate(() => { void window.vuiFixture.start(); });
  await page.getByRole("button", { name: "Callbacks 0" }).click();
  await page.getByRole("button", { name: "Callbacks 1" }).waitFor();
  await page.evaluate(() => window.vuiFixture.resolve());
  assert.deepEqual(await page.evaluate(() => window.vuiFixture.events), ["0:start", "1:success", "1:end"]);
  const cancelled = await page.evaluate(async () => {
    const op = window.vuiFixture.start();
    op.cancel("user");
    window.vuiFixture.resolve();
    await op.promise.catch(() => undefined);
    return window.vuiFixture.events.slice(-3);
  });
  assert.deepEqual(cancelled, ["1:start", "1:cancel:user", "1:end"]);
  assert.deepEqual(await page.evaluate(() => window.vuiFixture.checkUnmount()), {
    events: ["1:start", "1:start", "motion:start"],
    aborted: [true, true],
    outcomes: ["AbortError", "AbortError", "AbortError"],
    staleMotion: "unmounted"
  });
  assert.deepEqual(errors, []);

  const brotli = brotliCompressSync(bundle.contents, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  console.log(`[test:package-browser] PASS | ${renderer} | chromium=${browser.version()} | 8 glyphs + 2 prose faces | Dialog, OffscreenCanvas, lifecycle, CSP and axe | fixture JS Brotli=${brotli.length}B | UI pack sha256=${ui.sha256} | lifecycle pack sha256=${lifecycle.sha256}`);
} finally {
  await browser?.close();
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
  fs.rmSync(scratch, { recursive: true, force: true });
}

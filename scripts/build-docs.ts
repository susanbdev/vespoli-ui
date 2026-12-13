import { parseExamples } from "../packages/docs/src/site/examples.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import ts from "typescript";
import { validateWoff2Binary } from "../packages/styled-compiler/src/fonts.ts";
import { generateAllDocumentation } from "../packages/docs/src/generator.ts";
import { checkDocsOutput, checkedPath, writeOutput } from "../packages/docs/src/benchmarks/io.mjs";
import {
  emitDocumentationCss,
  emitShowcaseThemeCss,
  type HostedVariableFontSpec
} from "../packages/docs/src/theme-sheet.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");
const DOCS_SRC = path.join(REPO_ROOT, "packages", "docs", "src");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const requireFromHere = createRequire(import.meta.url);

function typecheckDocsAndExamples(): void {
  const entryFiles = [
    path.join(DOCS_SRC, "examples.tsx"),
    path.join(DOCS_SRC, "showcase.tsx"),
    path.join(DOCS_SRC, "showcase-client.tsx"),
    path.join(DOCS_SRC, "edge-ssr.tsx"),
    path.join(DOCS_SRC, "index.ts")
  ];

  const program = ts.createProgram(entryFiles, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    baseUrl: REPO_ROOT,
    paths: {
      "@susanbdev/ui": ["./packages/ui/src/index.ts"],
      "@susanbdev/styled": ["./packages/styled/src/index.ts"],
      "@susanbdev/lifecycle": ["./packages/lifecycle/src/index.ts"],
      "@susanbdev/data": ["./packages/data/src/index.ts"],
      "@susanbdev/contracts": ["./packages/contracts/src/index.ts"],
      "@susanbdev/contracts/reference-validators": [
        "./packages/contracts/dist/reference-validators.d.ts"
      ]
    }
  });

  const allDiagnostics: ts.Diagnostic[] = [];
  for (const file of entryFiles) {
    const sf = program.getSourceFile(file);
    if (sf) {
      allDiagnostics.push(...ts.getPreEmitDiagnostics(program, sf));
    }
  }

  if (allDiagnostics.length > 0) {
    const msg = allDiagnostics
      .slice(0, 8)
      .map((d) => {
        const rel = d.file ? path.relative(REPO_ROOT, d.file.fileName) : "unknown";
        const pos =
          d.file && d.start !== undefined
            ? d.file.getLineAndCharacterOfPosition(d.start)
            : null;
        const loc = pos ? `${rel}:${pos.line + 1}:${pos.character + 1}` : rel;
        return `${loc}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
      })
      .join("\n");
    throw new Error(`TypeScript strict check failed in @vespoli/docs:\n${msg}`);
  }
}

function emitOrVerifyOutput(
  relPath: string,
  content: string | Uint8Array,
  checkOnly: boolean,
  normalize?: (text: string) => string
): void {
  if (!checkOnly) {
    writeOutput(REPO_ROOT, relPath, content);
    return;
  }
  const target = checkedPath(REPO_ROOT, relPath, "file");
  if (normalize && typeof content === "string") {
    const actualText = fs.readFileSync(target, "utf8");
    if (normalize(actualText) !== normalize(content)) {
      throw new Error(`Documentation site drift detected: ${relPath} -- run npm run docs:build`);
    }
    return;
  }
  const expected = typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
  const actual = fs.readFileSync(target);
  if (Buffer.compare(actual, expected) !== 0) {
    throw new Error(`Documentation site drift detected: ${relPath} -- run npm run docs:build`);
  }
}

function normalizeShowcaseTimestamps(html: string): string {
  return html.replace(/"(dehydratedAt|dataUpdatedAt)":\d+/g, '"$1":0');
}

function stageApprovedFonts(checkOnly: boolean): HostedVariableFontSpec[] {
  // Copy core glyph font so ./fonts/vui-glyphs.woff2 resolves inside site
  const glyphSrc = checkedPath(REPO_ROOT, "dist/fonts/vui-glyphs.woff2", "file", true);
  if (fs.existsSync(glyphSrc)) {
    emitOrVerifyOutput("packages/docs/dist/site/fonts/vui-glyphs.woff2", fs.readFileSync(glyphSrc), checkOnly);
  }

  const candidates: ReadonlyArray<{
    specifier: string;
    fileName: string;
    family: string;
    weight: string;
  }> = [
    {
      specifier:
        "@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2",
      fileName: "instrument-sans-latin-wght-normal.woff2",
      family: "Instrument Sans Variable",
      weight: "400 700"
    },
    {
      specifier:
        "@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2",
      fileName: "fraunces-latin-wght-normal.woff2",
      family: "Fraunces Variable",
      weight: "300 900"
    }
  ];

  const hosted: HostedVariableFontSpec[] = [];
  for (const item of candidates) {
    const resolvedPath = requireFromHere.resolve(item.specifier);
    const buf = fs.readFileSync(resolvedPath);
    validateWoff2Binary(buf);
    emitOrVerifyOutput(`packages/docs/dist/site/fonts/${item.fileName}`, buf, checkOnly);
    hosted.push({
      family: item.family,
      fileName: item.fileName,
      weight: item.weight,
      style: "normal"
    });
  }

  return hosted;
}

async function buildShowcaseSite(
  hostedFonts: readonly HostedVariableFontSpec[],
  checkOnly: boolean
): Promise<{ clientJsBytes: number; edgeWorkerBytes: number; stylesCssBytes: number }> {
  const baseCss = fs.readFileSync(checkedPath(REPO_ROOT, "dist/styles.css", "file"), "utf8");
  const themeCss = emitShowcaseThemeCss(hostedFonts);
  const fullCss = `${baseCss}\n${themeCss}\n${emitDocumentationCss()}`;
  emitOrVerifyOutput("packages/docs/dist/site/styles.css", fullCss, checkOnly);

  // Comparison builds share a read-only dependency install. Resolve first-party
  // exports against the revision being built, even across workspace renames.
  const alias: Record<string, string> = {};
  for (const id of ["ui", "styled", "lifecycle", "contracts", "data"]) {
    const resolve = createRequire(path.join(REPO_ROOT, "packages", id, "package.json"));
    const { name } = resolve("./package.json");
    const suffix = id === "ui" ? "/canvas" : id === "contracts" ? "/reference-validators" : "";
    if (suffix) alias[name + suffix] = resolve.resolve(name + suffix);
    alias[name] = resolve.resolve(name);
  }

  const externalVendors = [
    "react",
    "react-dom",
    "react-dom/client",
    "react-dom/server",
    "react/jsx-runtime",
    "@tanstack/react-query",
    "ajv",
    "ajv-formats"
  ];

  // Bundle first-party client hydration entrypoint (third-party vendors external)
  const client = await esbuild.build({
    alias,
    entryPoints: [path.join(DOCS_SRC, "showcase-client.tsx")],
    write: false,
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    external: externalVendors,
    target: ["es2022"],
    jsx: "automatic"
  });

  // Bundle first-party Edge SSR Worker (WinterCG / Cloudflare workerd compatible)
  const worker = await esbuild.build({
    alias,
    entryPoints: [path.join(DOCS_SRC, "edge-ssr.tsx")],
    write: false,
    bundle: true,
    minify: false,
    format: "esm",
    platform: "neutral",
    external: externalVendors,
    mainFields: ["browser", "module", "main"],
    conditions: ["workerd", "worker", "browser", "import", "default"],
    target: ["es2022"],
    jsx: "automatic"
  });

  for (const [srcName, outName] of [
    ["canvas.mjs", "canvas.mjs"],
    ["canvas-worker.mjs", "canvas-worker.mjs"],
    ["playground.mjs", "cookbook-playground.mjs"]
  ]) {
    const built = await esbuild.build({
      alias,
      entryPoints: [path.join(DOCS_SRC, "site", srcName)],
      write: false, bundle: true, minify: true, target: ["es2022"], format: "esm", platform: "browser"
    });
    emitOrVerifyOutput("packages/docs/dist/site/" + outName, built.outputFiles[0].contents, checkOnly);
  }

  // Bundle executable examples for runtime semantic HTML verification
  const examples = await esbuild.build({
    alias,
    entryPoints: [path.join(DOCS_SRC, "examples.tsx")],
    write: false,
    bundle: true,
    format: "esm",
    platform: "node",
    external: ["react", "react/jsx-runtime"],
    target: ["es2022"],
    jsx: "automatic"
  });

  const clientBytes = client.outputFiles[0].contents;
  const workerBytes = worker.outputFiles[0].contents;
  const examplesBytes = examples.outputFiles[0].contents;

  // Give the worker its normal dependency resolution without importing a
  // previous or shared site artifact.
  const renderDir = fs.mkdtempSync(path.join(DOCS_DIST, ".vui-render-"));
  let html: string;
  try {
    const renderFile = path.join(renderDir, "edge-worker.mjs");
    fs.writeFileSync(renderFile, workerBytes, { flag: "wx", mode: 0o600 });
    const workerMod = (await import(pathToFileURL(renderFile).href)) as {
      handleEdgeShowcaseRequest: (req: Request) => Promise<Response>;
    };
    const response = await workerMod.handleEdgeShowcaseRequest(
      new Request("http://127.0.0.1:8787/?theme=verdant")
    );
    html = await response.text();
  } finally {
    fs.rmSync(renderDir, { recursive: true, force: true });
  }
  emitOrVerifyOutput("packages/docs/dist/site/showcase-client.js", clientBytes, checkOnly);
  emitOrVerifyOutput("packages/docs/dist/site/edge-worker.js", workerBytes, checkOnly);
  emitOrVerifyOutput("packages/docs/dist/examples-bundle.js", examplesBytes, checkOnly);
  emitOrVerifyOutput("packages/docs/dist/site/index.html", html, checkOnly, normalizeShowcaseTimestamps);

  return {
    clientJsBytes: clientBytes.byteLength,
    edgeWorkerBytes: workerBytes.byteLength,
    stylesCssBytes: Buffer.byteLength(fullCss, "utf8")
  };
}

export async function buildDocs(
  { checkOnly = false, liveRun }: { checkOnly?: boolean; liveRun?: unknown } = {}
): Promise<void> {
  checkDocsOutput(REPO_ROOT);
  const exampleIds = parseExamples(fs.readFileSync(path.join(DOCS_SRC, "examples.tsx"), "utf8")).map(({ id }) => id);
  const manifestPath = checkedPath(REPO_ROOT, "dist/manifest.json", "file");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { components: { name: string }[] };
  for (const { name } of manifest.components) {
    assert.ok(typeof name === "string" && /^[A-Z][A-Za-z0-9]*$/.test(name), "Invalid component name in build manifest.");
  }
  typecheckDocsAndExamples();
  const { writeBenchmarks } = await import("../packages/docs/src/benchmarks/emit.mjs");

  if (checkOnly) {
    const manifestFile = path.join(DOCS_DIST, "docs-manifest.json");
    if (!fs.existsSync(manifestFile)) {
      throw new Error(
        "Missing packages/docs/dist/docs-manifest.json -- run npm run docs:build"
      );
    }
    const previous = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as {
      sourceDigest: string;
      componentCount: number;
      generatedFiles: string[];
    };
    const refreshed = generateAllDocumentation(REPO_ROOT, exampleIds, { checkOnly: true });
    if (previous.sourceDigest !== refreshed.sourceDigest) {
      throw new Error(
        `Documentation source digest drift detected (${previous.sourceDigest} != ${refreshed.sourceDigest})`
      );
    }
    const hostedFonts = stageApprovedFonts(true);
    await buildShowcaseSite(hostedFonts, true);
    writeBenchmarks(REPO_ROOT, true, liveRun);
    console.log(
      `[docs:check] PASS | components=${refreshed.componentCount} | examples=${refreshed.exampleCount} | digest=${refreshed.sourceDigest.slice(0, 19)}`
    );
    return;
  }

  const summary = generateAllDocumentation(REPO_ROOT, exampleIds);
  const hostedFonts = stageApprovedFonts(false);
  const siteStats = await buildShowcaseSite(hostedFonts, false);
  writeBenchmarks(REPO_ROOT, false, liveRun);

  console.log(
    `[docs:build] PASS | components=${summary.componentCount} | tokens=${summary.tokenCount} | examples=${summary.exampleCount} | clientJs=${siteStats.clientJsBytes}B | edgeWorker=${siteStats.edgeWorkerBytes}B`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildDocs({ checkOnly: process.argv.includes("--check") }).catch((err: unknown) => {
    console.error("[docs] FAIL:", err);
    process.exitCode = 1;
  });
}

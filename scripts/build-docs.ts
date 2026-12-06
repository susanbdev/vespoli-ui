import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import ts from "typescript";
import { validateWoff2Binary } from "../packages/styled-compiler/src/fonts.ts";
import { generateAllDocumentation } from "../packages/docs/src/generator.ts";
import { writeBenchmarks } from "../packages/docs/src/benchmarks/emit.mjs";
import {
  emitShowcaseThemeCss,
  type HostedVariableFontSpec
} from "../packages/docs/src/theme-sheet.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");
const DOCS_SRC = path.join(REPO_ROOT, "packages", "docs", "src");
const DOCS_DIST = path.join(REPO_ROOT, "packages", "docs", "dist");
const SITE_DIST = path.join(DOCS_DIST, "site");
const requireFromHere = createRequire(import.meta.url);

const EXAMPLE_IDS = [
  "account-settings-form",
  "selection-and-filtering",
  "dense-virtual-table",
  "overlay-and-inspector",
  "editorial-typography",
  "async-lifecycle-status"
] as const;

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
      "vespoli-ui": ["./packages/ui/src/index.ts"],
      "@vespoli/styled": ["./packages/styled/src/index.ts"],
      "@vespoli/lifecycle": ["./packages/lifecycle/src/index.ts"],
      "@vespoli/data": ["./packages/data/src/index.ts"],
      "@vespoli/contracts": ["./packages/contracts/src/index.ts"],
      "@vespoli/contracts/reference-validators": [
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

function stageApprovedFonts(fontsOutDir: string): HostedVariableFontSpec[] {
  fs.mkdirSync(fontsOutDir, { recursive: true });

  // Copy core glyph font so ./fonts/vui-glyphs.woff2 resolves inside site
  const glyphSrc = path.join(REPO_ROOT, "dist", "fonts", "vui-glyphs.woff2");
  if (fs.existsSync(glyphSrc)) {
    fs.copyFileSync(glyphSrc, path.join(fontsOutDir, "vui-glyphs.woff2"));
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
    fs.writeFileSync(path.join(fontsOutDir, item.fileName), buf);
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
  hostedFonts: readonly HostedVariableFontSpec[]
): Promise<{ clientJsBytes: number; edgeWorkerBytes: number; stylesCssBytes: number }> {
  fs.mkdirSync(SITE_DIST, { recursive: true });

  const baseCss = fs.readFileSync(path.join(REPO_ROOT, "dist", "styles.css"), "utf8");
  const themeCss = emitShowcaseThemeCss(hostedFonts);
  const fullCss = `${baseCss}\n${themeCss}`;
  fs.writeFileSync(path.join(SITE_DIST, "styles.css"), fullCss, "utf8");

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
  const clientOut = path.join(SITE_DIST, "showcase-client.js");
  await esbuild.build({
    entryPoints: [path.join(DOCS_SRC, "showcase-client.tsx")],
    outfile: clientOut,
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    external: externalVendors,
    target: ["es2022"],
    jsx: "automatic"
  });

  // Bundle first-party Edge SSR Worker (WinterCG / Cloudflare workerd compatible)
  const workerOut = path.join(SITE_DIST, "edge-worker.js");
  await esbuild.build({
    entryPoints: [path.join(DOCS_SRC, "edge-ssr.tsx")],
    outfile: workerOut,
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

  // Bundle executable examples for runtime semantic HTML verification
  await esbuild.build({
    entryPoints: [path.join(DOCS_SRC, "examples.tsx")],
    outfile: path.join(DOCS_DIST, "examples-bundle.js"),
    bundle: true,
    format: "esm",
    platform: "node",
    external: ["react", "react/jsx-runtime"],
    target: ["es2022"],
    jsx: "automatic"
  });

  // Render static SSR index.html using the compiled edge-worker module!
  const workerMod = (await import(`file://${workerOut}`)) as {
    handleEdgeShowcaseRequest: (req: Request) => Promise<Response>;
  };
  const ssrRes = await workerMod.handleEdgeShowcaseRequest(
    new Request("http://127.0.0.1:8787/?theme=verdant")
  );
  const html = await ssrRes.text();
  fs.writeFileSync(path.join(SITE_DIST, "index.html"), html, "utf8");

  return {
    clientJsBytes: fs.statSync(clientOut).size,
    edgeWorkerBytes: fs.statSync(workerOut).size,
    stylesCssBytes: Buffer.byteLength(fullCss, "utf8")
  };
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes("--check");
  typecheckDocsAndExamples();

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
    const refreshed = generateAllDocumentation(REPO_ROOT, EXAMPLE_IDS);
    if (previous.sourceDigest !== refreshed.sourceDigest) {
      throw new Error(
        `Documentation source digest drift detected (${previous.sourceDigest} != ${refreshed.sourceDigest})`
      );
    }
    for (const rel of refreshed.generatedFiles) {
      if (!fs.existsSync(path.join(DOCS_DIST, rel))) {
        throw new Error(`Missing generated documentation file: ${rel}`);
      }
    }
    writeBenchmarks(REPO_ROOT, DOCS_DIST, SITE_DIST, true);
    console.log(
      `[docs:check] PASS | components=${refreshed.componentCount} | examples=${refreshed.exampleCount} | digest=${refreshed.sourceDigest.slice(0, 19)}`
    );
    return;
  }

  const summary = generateAllDocumentation(REPO_ROOT, EXAMPLE_IDS);
  const hostedFonts = stageApprovedFonts(path.join(SITE_DIST, "fonts"));
  const siteStats = await buildShowcaseSite(hostedFonts);
  writeBenchmarks(REPO_ROOT, DOCS_DIST, SITE_DIST, false);

  console.log(
    `[docs:build] PASS | components=${summary.componentCount} | tokens=${summary.tokenCount} | examples=${summary.exampleCount} | clientJs=${siteStats.clientJsBytes}B | edgeWorker=${siteStats.edgeWorkerBytes}B`
  );
}

main().catch((err: unknown) => {
  console.error("[docs] FAIL:", err);
  process.exit(1);
});

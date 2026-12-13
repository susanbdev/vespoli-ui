import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  compileScssFile,
  compileScssInline
} from "../packages/styled-compiler/src/index.ts";
import { buildAll } from "./build.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");

const REQUIRED_LAYER_ORDER =
  "@layer vui.reset,vui.tokens,vui.typography,vui.grid,vui.components,vui.transitions,vui.utilities;";

export async function verifyScssGate(): Promise<void> {
  const scssDir = path.join(REPO_ROOT, "dist", "scss");
  if (!fs.existsSync(path.join(scssDir, "index.scss"))) {
    buildAll();
  }

  // 1. Deterministic compilation of dist/scss/index.scss across runs
  const indexScss = path.join(scssDir, "index.scss");
  const runA = compileScssFile(indexScss, true);
  const runB = compileScssFile(indexScss, true);
  if (runA !== runB) {
    throw new Error("[check-scss] Non-deterministic index.scss compilation");
  }
  if (!runA.startsWith(REQUIRED_LAYER_ORDER)) {
    throw new Error(
      `[check-scss] Missing required cascade order header: ${REQUIRED_LAYER_ORDER}`
    );
  }

  // 2. Verify 50% Customization Dial: @use '@susanbdev/ui/scss' with ($ButtonPaddingX: 10px, $color-accent: #38bdf8, $GridGutter: 24px, $RowHeight: 40px)
  const customConsumerScss = `@use "@susanbdev/ui/scss" with ($ButtonPaddingX: 10px, $color-accent: #38bdf8, $GridGutter: 24px, $RowHeight: 40px);`;
  const customCss = compileScssInline(customConsumerScss, scssDir, true);
  if (
    !customCss.includes("--vui-color-accent:#38bdf8") ||
    !customCss.includes("10px") ||
    !customCss.includes("padding-inline:24px") ||
    !customCss.includes('[data-bit="0"]{height:40px}') ||
    !customCss.includes('[data-bit="2"]{height:160px}')
  ) {
    throw new Error(
      "[check-scss] @use '@susanbdev/ui/scss' with (...) variable overrides (including $RowHeight) failed to propagate"
    );
  }

  // 3. Compile every dist/scss/components/_*.scss partial standalone with 0 undeclared symbols
  const compDir = path.join(scssDir, "components");
  const partials = fs
    .readdirSync(compDir)
    .filter((f) => f.startsWith("_") && f.endsWith(".scss"))
    .sort();

  if (partials.length === 0) {
    throw new Error("[check-scss] No component SCSS partials found");
  }

  for (const partial of partials) {
    const fullPath = path.join(compDir, partial);
    const rawScss = fs.readFileSync(fullPath, "utf8");

    // Verify PascalCase SCSS variables obey <= 3 word naming ceiling and 0 banned suffixes
    const varMatches = rawScss.matchAll(/\$([A-Z][A-Za-z0-9_]*)\s*:/g);
    for (const m of varMatches) {
      const varName = m[1] ?? "";
      const words = (varName.match(/[A-Z][a-z0-9]*/g) ?? []).length;
      if (words >= 4) {
        throw new Error(
          `[check-scss] SCSS variable '$${varName}' in ${partial} exceeds 3-word ceiling`
        );
      }
      if (/(?:Wrapper|Root|Contract|Container)$/.test(varName)) {
        throw new Error(
          `[check-scss] Banned suffix on SCSS variable '$${varName}' in ${partial}`
        );
      }
    }

    const cssA = compileScssFile(fullPath, true);
    const cssB = compileScssFile(fullPath, true);
    if (cssA !== cssB || cssA.length === 0) {
      throw new Error(
        `[check-scss] Standalone compilation failed or non-deterministic for ${partial}`
      );
    }

    if (partial === "_virtual-spacer.scss") {
      const componentCss = cssA.split("@layer vui.components{")[1];
      if (!componentCss?.includes('[data-bit="17"]{height:4718592px}')) {
        throw new Error("[check-scss] Standalone VirtualSpacer compilation is missing its highest spacer bit");
      }
      console.log(`[size] VirtualSpacer component CSS=${Buffer.byteLength(componentCss, "utf8")}B`);
    }
  }

  // 4. Validate generated SCSS against reference Dart Sass implementation when available
  let dartSassVerified = false;
  try {
    const sass = await import("sass");
    const sassFull = sass.compile(indexScss, { style: "compressed" });
    if (!sassFull.css.includes("@layer vui.reset")) {
      throw new Error("[check-scss] Dart Sass compiled output missing @layer vui.reset");
    }
    const sassConfigured = sass.compileString(customConsumerScss, {
      style: "compressed",
      importers: [
        {
          findFileUrl(url: string) {
            if (url === "@susanbdev/ui/scss") {
              return pathToFileURL(indexScss);
            }
            if (url.startsWith("@susanbdev/ui/scss/")) {
              const sub = url.slice("@susanbdev/ui/scss/".length);
              return pathToFileURL(path.join(scssDir, `${sub}.scss`));
            }
            return null;
          }
        }
      ]
    });
    if (
      !sassConfigured.css.includes("#38bdf8") ||
      !sassConfigured.css.includes("10px") ||
      !sassConfigured.css.includes("160px")
    ) {
      throw new Error("[check-scss] Dart Sass @use ... with (...) overrides failed");
    }
    for (const partial of partials) {
      const res = sass.compile(path.join(compDir, partial), {
        style: "compressed"
      });
      if (res.css.length === 0) {
        throw new Error(`[check-scss] Dart Sass produced empty output for ${partial}`);
      }
    }
    dartSassVerified = true;
  } catch (err) {
    if (
      err instanceof Error &&
      "code" in err &&
      (err as { code?: string }).code === "ERR_MODULE_NOT_FOUND"
    ) {
      dartSassVerified = false;
    } else {
      throw err;
    }
  }

  console.log(
    `[check-scss] PASS | partials=${partials.length} | deterministic=true | @use-with-overrides=verified | dart_sass=${dartSassVerified}`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await verifyScssGate();
}

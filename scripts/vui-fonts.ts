import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  emitSelfHostedFontCss,
  fetchBoundedHttpsBytes,
  parseUntrustedGoogleFontsCss,
  validateApprovedFontUrl,
  validateWoff2Binary,
  verifyFontLicense
} from "../packages/styled-compiler/src/fonts.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const sub = args[0];

  if (sub !== "import" || !args[1]) {
    console.log(
      "Usage: vui fonts import <approved-https-google-fonts-url> --sha256 <hex> --license <OFL-1.1|Apache-2.0|MIT> --holder <copyright>"
    );
    return;
  }

  const rawUrl = args[1];
  const getFlag = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : undefined;
  };

  const expectedSha256 = getFlag("--sha256");
  const license = getFlag("--license") ?? "OFL-1.1";
  const copyrightHolder = getFlag("--holder") ?? "";
  if (!expectedSha256) {
    throw new Error("Missing required --sha256 <hex> flag for deterministic font pinning");
  }

  validateApprovedFontUrl(rawUrl);
  const cssBytes = await fetchBoundedHttpsBytes(rawUrl);
  const faces = parseUntrustedGoogleFontsCss(cssBytes.toString("utf8"));
  if (faces.length === 0) {
    throw new Error("No valid WOFF2 @font-face declarations found in CSS response");
  }

  const primary = faces[0]!;
  const woff2Buf = await fetchBoundedHttpsBytes(primary.srcUrl);
  const info = validateWoff2Binary(woff2Buf, expectedSha256);

  const spec = {
    id: primary.family.toLowerCase().replace(/\s+/g, "-"),
    family: primary.family,
    sourceUrl: rawUrl,
    expectedSha256,
    version: getFlag("--version") ?? "1.0.0",
    weight: primary.weight,
    style: (primary.style === "italic" ? "italic" : "normal") as "normal" | "italic",
    subset: "latin",
    unicodeRange: primary.unicodeRange ?? "U+0000-00FF",
    license,
    copyrightHolder,
    preloadRecommended: true
  };
  verifyFontLicense(spec);

  const outDir = path.join(REPO_ROOT, "dist", "fonts");
  const cssOutDir = path.join(REPO_ROOT, "dist", "css");
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(cssOutDir, { recursive: true });

  const fileName = `${spec.id}-${info.sha256.slice(0, 8)}.woff2`;
  fs.writeFileSync(path.join(outDir, fileName), woff2Buf);
  fs.writeFileSync(
    path.join(cssOutDir, `fonts-${spec.id}.css`),
    emitSelfHostedFontCss(spec, fileName),
    "utf8"
  );

  console.log(
    `[vui-fonts] Imported ${spec.family} -> dist/fonts/${fileName} (${info.bytes} B, sha256=${info.sha256})`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}

import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import zlib from "node:zlib";
import { fontFace } from "../../styled/src/index.ts";
import type { FontAssetRecord, FontManifestDoc } from "./manifests.ts";

export const APPROVED_FONT_HOSTS = new Set([
  "fonts.googleapis.com",
  "fonts.gstatic.com"
]);

export const APPROVED_FONT_LICENSES = new Set([
  "OFL-1.1",
  "Apache-2.0",
  "MIT",
  "Ubuntu-Font-1.0"
]);

export const MAX_FONT_DOWNLOAD_BYTES = 512 * 1024;

export interface FontImportSpec {
  readonly id: string;
  readonly family: string;
  readonly sourceUrl?: string;
  readonly localWoff2Buffer?: Buffer;
  readonly expectedSha256: string;
  readonly version: string;
  readonly weight: string;
  readonly style: "normal" | "italic";
  readonly subset: string;
  readonly unicodeRange: string;
  readonly license: string;
  readonly copyrightHolder: string;
  readonly reservedFontName?: string;
  readonly preloadRecommended: boolean;
  readonly fallbackMetrics?: {
    readonly fallbackFamily: string;
    readonly sizeAdjust: string;
    readonly ascentOverride: string;
    readonly descentOverride: string;
    readonly lineGapOverride: string;
  };
}

export interface ValidatedWoff2Info {
  readonly bytes: number;
  readonly sha256: string;
  readonly numTables: number;
  readonly uncompressedSfntBytes: number;
}

export function computeSha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function validateWoff2Binary(
  buf: Buffer,
  expectedSha256?: string
): ValidatedWoff2Info {
  if (buf.length < 48) {
    throw new Error("VUI_FONT_001: WOFF2 binary is smaller than 48-byte header");
  }
  if (buf.length > MAX_FONT_DOWNLOAD_BYTES) {
    throw new Error(
      `VUI_FONT_002: WOFF2 binary (${buf.length} B) exceeds ${MAX_FONT_DOWNLOAD_BYTES} B limit`
    );
  }
  const magic = buf.subarray(0, 4).toString("ascii");
  if (magic !== "wOF2") {
    throw new Error(`VUI_FONT_003: Invalid WOFF2 magic '${magic}' (expected 'wOF2')`);
  }
  const flavor = buf.readUInt32BE(4);
  if (flavor !== 0x00010000 && flavor !== 0x4f54544f) {
    throw new Error(`VUI_FONT_004: Unsupported SFNT flavor 0x${flavor.toString(16)}`);
  }
  const reportedLen = buf.readUInt32BE(8);
  if (reportedLen !== buf.length) {
    throw new Error(
      `VUI_FONT_005: WOFF2 header length (${reportedLen}) mismatches actual length (${buf.length})`
    );
  }
  const numTables = buf.readUInt16BE(12);
  const compressedLen = buf.readUInt32BE(20);
  if (numTables === 0 || numTables > 64 || compressedLen === 0 || compressedLen >= buf.length) {
    throw new Error(
      `VUI_FONT_006: Invalid WOFF2 table directory or compressed stream bounds`
    );
  }

  const readUIntBase128 = (startOffset: number): { value: number; next: number } => {
    let accum = 0;
    let cursor = startOffset;
    for (let i = 0; i < 5; i += 1) {
      if (cursor >= buf.length) {
        throw new Error("VUI_FONT_006: Truncated UIntBase128 in WOFF2 table directory");
      }
      const byte = buf[cursor]!;
      cursor += 1;
      if (i === 0 && byte === 0x80) {
        throw new Error("VUI_FONT_006: Leading zero in WOFF2 UIntBase128");
      }
      if ((accum & 0xfe000000) !== 0) {
        throw new Error("VUI_FONT_006: Overflow in WOFF2 UIntBase128");
      }
      accum = ((accum << 7) | (byte & 0x7f)) >>> 0;
      if ((byte & 0x80) === 0) {
        return { value: accum, next: cursor };
      }
    }
    throw new Error("VUI_FONT_006: UIntBase128 exceeds 5 bytes in WOFF2");
  };

  let streamStart = 48;
  for (let t = 0; t < numTables; t += 1) {
    if (streamStart >= buf.length) {
      throw new Error("VUI_FONT_006: Truncated WOFF2 table entry");
    }
    const flags = buf[streamStart++]!;
    const tagIndex = flags & 0x3f;
    const transform = flags >>> 6;
    if (tagIndex === 63) streamStart += 4;
    streamStart = readUIntBase128(streamStart).next;
    const isOutline = tagIndex === 10 || tagIndex === 11;
    if (isOutline ? transform !== 3 : transform !== 0) {
      streamStart = readUIntBase128(streamStart).next;
    }
  }
  if (streamStart + compressedLen > buf.length) {
    throw new Error("VUI_FONT_006: Truncated WOFF2 compressed block");
  }

  let decompressed: Buffer;
  try {
    decompressed = zlib.brotliDecompressSync(
      buf.subarray(streamStart, streamStart + compressedLen),
      { maxOutputLength: 8 * 1024 * 1024 }
    );
  } catch (err) {
    throw new Error(`VUI_FONT_007: WOFF2 Brotli decompression failed: ${String(err)}`);
  }
  if (decompressed.length === 0) {
    throw new Error("VUI_FONT_008: Empty decompressed SFNT stream in WOFF2");
  }

  const sha256 = computeSha256(buf);
  if (expectedSha256 && sha256 !== expectedSha256.toLowerCase()) {
    throw new Error(
      `VUI_FONT_009: SHA-256 mismatch (expected ${expectedSha256}, got ${sha256})`
    );
  }

  return {
    bytes: buf.length,
    sha256,
    numTables,
    uncompressedSfntBytes: buf.readUInt32BE(16)
  };
}

export function verifyFontLicense(spec: FontImportSpec): void {
  if (!APPROVED_FONT_LICENSES.has(spec.license)) {
    throw new Error(
      `VUI_FONT_010: Unapproved redistribution license '${spec.license}' for ${spec.family}`
    );
  }
  if (!spec.copyrightHolder || spec.copyrightHolder.trim().length < 3) {
    throw new Error(
      `VUI_FONT_011: Missing copyright notice holder for ${spec.family}`
    );
  }
  if (
    spec.reservedFontName &&
    spec.family !== spec.reservedFontName &&
    spec.family.toLowerCase().includes(spec.reservedFontName.toLowerCase())
  ) {
    throw new Error(
      `VUI_FONT_012: Modified font family '${spec.family}' violates Reserved Font Name '${spec.reservedFontName}'`
    );
  }
}

export function validateApprovedFontUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`VUI_FONT_013: Invalid font URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`VUI_FONT_014: Font URL must use https: (${parsed.protocol})`);
  }
  if (!APPROVED_FONT_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `VUI_FONT_015: Unapproved font host '${parsed.hostname}' (allowed: ${Array.from(APPROVED_FONT_HOSTS).join(", ")})`
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error("VUI_FONT_016: Credentials in font URL are prohibited");
  }
  return parsed;
}

export function parseUntrustedGoogleFontsCss(cssText: string): ReadonlyArray<{
  readonly family: string;
  readonly style: string;
  readonly weight: string;
  readonly srcUrl: string;
  readonly unicodeRange?: string;
}> {
  if (cssText.length > 64 * 1024) {
    throw new Error("VUI_FONT_017: Downloaded CSS exceeds 64 KiB cap");
  }
  if (/@import\b/i.test(cssText) || /expression\s*\(/i.test(cssText) || /javascript:/i.test(cssText)) {
    throw new Error("VUI_FONT_018: Prohibited @import or executable construct in untrusted font CSS");
  }
  const results: Array<{
    family: string;
    style: string;
    weight: string;
    srcUrl: string;
    unicodeRange?: string;
  }> = [];
  const blockRe = /@font-face\s*\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(cssText)) !== null) {
    const body = match[1] ?? "";
    const fam = body.match(/font-family:\s*['"]([^'"]+)['"]/)?.[1];
    const style = body.match(/font-style:\s*([a-z]+)/)?.[1] ?? "normal";
    const weight = body.match(/font-weight:\s*([0-9]+(?:\s+[0-9]+)?)/)?.[1] ?? "400";
    const urlMatch = body.match(/src:\s*url\((['"]?)(https:\/\/[^)'"]+\.woff2)\1\)\s*format\(['"]woff2['"]\)/);
    const uRange = body.match(/unicode-range:\s*([^;]+);/)?.[1]?.trim();
    if (fam && urlMatch?.[2]) {
      validateApprovedFontUrl(urlMatch[2]);
      results.push({
        family: fam,
        style,
        weight,
        srcUrl: urlMatch[2],
        unicodeRange: uRange
      });
    }
  }
  return results;
}

export function fetchBoundedHttpsBytes(rawUrl: string): Promise<Buffer> {
  const parsed = validateApprovedFontUrl(rawUrl);
  return new Promise((resolve, reject) => {
    const req = https.get(
      parsed,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36"
        },
        timeout: 8000
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(
            new Error(
              `VUI_FONT_019: Unexpected HTTP status ${res.statusCode ?? 0} (redirects are prohibited)`
            )
          );
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_FONT_DOWNLOAD_BYTES) {
            req.destroy();
            reject(new Error("VUI_FONT_002: Font download exceeded 512 KiB cap"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("VUI_FONT_020: Font acquisition request timed out"));
    });
    req.on("error", reject);
  });
}

export function emitSelfHostedFontCss(
  spec: FontImportSpec,
  contentAddressedFileName: string,
  fontBaseUrl = "../fonts"
): string {
  const blocks: string[] = [];
  blocks.push(
    fontFace({
      family: spec.family,
      src: `url("${fontBaseUrl}/${contentAddressedFileName}") format("woff2")`,
      weight: spec.weight,
      style: spec.style,
      display: "swap",
      unicodeRange: spec.unicodeRange
    }).cssText
  );

  if (spec.fallbackMetrics) {
    const fb = spec.fallbackMetrics;
    blocks.push(
      fontFace({
        family: `${spec.family} Fallback`,
        src: `local("${fb.fallbackFamily}")`,
        sizeAdjust: fb.sizeAdjust,
        ascentOverride: fb.ascentOverride,
        descentOverride: fb.descentOverride,
        lineGapOverride: fb.lineGapOverride
      }).cssText
    );
  }
  return `@layer vui.tokens {\n${blocks.join("\n\n")}\n}\n`;
}

const PROSE_RANGE = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";

const PROSE_FONTS = [
  {
    name: "instrument-sans",
    family: "Instrument Sans",
    sha256: "2ee17598a98d8a59e4df8152d015bec9ab8e4d5672cc0ab42bef806b568e3971",
    preloadRecommended: true,
    fallbackMetrics: {
      fallbackFamily: "Arial",
      sizeAdjust: "100.4%",
      ascentOverride: "97%",
      descentOverride: "24%",
      lineGapOverride: "0%"
    }
  },
  {
    name: "fraunces",
    family: "Fraunces",
    sha256: "7f9d191d999336d3b9790afa72e1358e50a13b06d4f289341e92a311967a80f9",
    preloadRecommended: false,
    fallbackMetrics: {
      fallbackFamily: "Georgia",
      sizeAdjust: "102.5%",
      ascentOverride: "94%",
      descentOverride: "25%",
      lineGapOverride: "0%"
    }
  }
] as const;

export type ProseFonts = Readonly<Record<"instrument-sans" | "fraunces", {
  readonly bytes: Buffer;
  readonly notice: string;
}>>;

export function emitOptionalFontsArtifacts(
  distDir: string,
  glyphWoff2: Buffer,
  proseFonts?: ProseFonts
): FontManifestDoc {
  const fontsDir = path.join(distDir, "fonts");
  const cssDir = path.join(distDir, "css");
  fs.mkdirSync(fontsDir, { recursive: true });
  fs.mkdirSync(cssDir, { recursive: true });

  const glyphInfo = validateWoff2Binary(glyphWoff2);
  const glyphLicense = "LicenseRef-susanbdev-Personal-Non-Commercial-1.0";
  const glyphNotice = fs.readFileSync(new URL("../LICENSE", import.meta.url), "utf8").trimEnd();
  const notices = [
    "VUI Self-Hosted Font Redistribution Notices",
    "",
    "vui-glyphs.woff2",
    `License: ${glyphLicense}`,
    glyphNotice
  ];
  const licenseNoticeFile = "fonts/COPYRIGHT.txt";
  const records: FontAssetRecord[] = [
    {
      id: "vui-glyphs",
      family: "vui-glyphs",
      fileName: "vui-glyphs.woff2",
      format: "woff2",
      weight: "400",
      style: "normal",
      subset: "pua-glyphs",
      unicodeRange: "U+E001-E008",
      bytes: glyphInfo.bytes,
      sha256: glyphInfo.sha256,
      license: glyphLicense,
      licenseNoticeFile,
      optional: false,
      preloadRecommended: false
    }
  ];

  if (proseFonts) {
    for (const entry of PROSE_FONTS) {
      const { bytes, notice: sourceNotice } = proseFonts[entry.name];
      const info = validateWoff2Binary(bytes, entry.sha256);
      const notice = sourceNotice.trimEnd();
      const spec: FontImportSpec = {
        id: `${entry.name}-latin`,
        family: entry.family,
        expectedSha256: entry.sha256,
        version: "5.3.0",
        weight: "400 700",
        style: "normal",
        subset: "latin",
        unicodeRange: PROSE_RANGE,
        license: "OFL-1.1",
        copyrightHolder: notice.split("\n", 1)[0]!,
        reservedFontName: entry.family,
        preloadRecommended: entry.preloadRecommended,
        fallbackMetrics: entry.fallbackMetrics
      };
      verifyFontLicense(spec);

      const fileName = `${spec.id}-${info.sha256.slice(0, 8)}.woff2`;
      fs.writeFileSync(path.join(fontsDir, fileName), bytes);
      fs.writeFileSync(
        path.join(cssDir, `fonts-${entry.name}.css`),
        emitSelfHostedFontCss(spec, fileName),
        "utf8"
      );
      notices.push("", entry.family, notice);
      records.push({
        id: spec.id,
        family: spec.family,
        fileName,
        format: "woff2",
        weight: spec.weight,
        style: spec.style,
        subset: spec.subset,
        unicodeRange: spec.unicodeRange,
        bytes: info.bytes,
        sha256: info.sha256,
        license: spec.license,
        licenseNoticeFile,
        optional: true,
        preloadRecommended: spec.preloadRecommended,
        fallbackMetrics: spec.fallbackMetrics
      });
    }
  }

  const manifest: FontManifestDoc = {
    schemaVersion: 1,
    version: "1.0.0",
    fonts: records
  };

  fs.writeFileSync(path.join(distDir, licenseNoticeFile), notices.join("\n") + "\n", "utf8");
  fs.writeFileSync(
    path.join(distDir, "font-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8"
  );

  return manifest;
}

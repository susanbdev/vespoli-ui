import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { THEME_PRESETS, TOKEN_LIST } from "../../styled/src/tokens.ts";
import type { ComponentAst } from "./ast-pass.ts";
import { toKebab } from "./ast-pass.ts";
import { emitOptionalFontsArtifacts, type ProseFonts } from "./fonts.ts";
import { GRID_COMPONENTS } from "./style-retention.ts";
import type {
  AssetEntry,
  AssetManifestDoc,
  ComponentManifestEntry,
  FontManifestDoc,
  ManifestDoc,
  TokenManifestDoc
} from "./manifests.ts";

export type { ComponentManifestEntry, ManifestDoc };

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, path.basename(THIS_DIR) === "dist" ? ".." : "../../..");

export function ensureRustCompiler(): string {
  if (path.basename(THIS_DIR) === "dist") {
    const target = path.resolve("target/vui-compiler");
    execFileSync("cargo", ["build", "--locked", "--offline", "--manifest-path",
      path.join(THIS_DIR, "native/Cargo.toml"), "--target-dir", target, "-p", "compiler"], {
      cwd: THIS_DIR, env: { ...process.env, CARGO_BUILD_JOBS: "1" }
    });
    return path.join(target, "debug", "vui-compile");
  }
  const debugBin = path.join(REPO_ROOT, "target", "debug", "vui-compile");
  const rustSrcDir = path.join(REPO_ROOT, "crates", "compiler", "src");
  let needsBuild = !fs.existsSync(debugBin);
  if (!needsBuild && fs.existsSync(rustSrcDir)) {
    const binMtime = fs.statSync(debugBin).mtimeMs;
    for (const entry of fs.readdirSync(rustSrcDir)) {
      if (entry.endsWith(".rs")) {
        const srcMtime = fs.statSync(path.join(rustSrcDir, entry)).mtimeMs;
        if (srcMtime > binMtime) {
          needsBuild = true;
          break;
        }
      }
    }
  }
  if (needsBuild) {
    execFileSync(
      "cargo",
      [
        "build",
        "--manifest-path",
        path.join(REPO_ROOT, "Cargo.toml"),
        "-p",
        "compiler",
        "--offline"
      ],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS ?? "1"
        },
        stdio: "inherit"
      }
    );
  }
  return debugBin;
}

export function compileScssFile(
  scssPath: string,
  minify = true,
  baseDir?: string
): string {
  const bin = ensureRustCompiler();
  const resolvedScss = path.resolve(scssPath);
  const pkgScssRoot = path.join(REPO_ROOT, "dist", "scss");
  const effectiveBase =
    baseDir ??
    (resolvedScss.startsWith(pkgScssRoot + path.sep) ? pkgScssRoot : undefined);
  const args = ["scss", resolvedScss];
  if (effectiveBase) {
    args.push("--base", path.resolve(effectiveBase));
  }
  if (minify) args.push("--minify");
  return execFileSync(bin, args, {
    cwd: REPO_ROOT,
    encoding: "utf8"
  });
}

export function compileScssInline(
  scssSource: string,
  baseDir: string,
  minify = true
): string {
  const bin = ensureRustCompiler();
  const args = ["scss-inline", path.resolve(baseDir)];
  if (minify) args.push("--minify");
  return execFileSync(bin, args, {
    cwd: REPO_ROOT,
    input: scssSource,
    encoding: "utf8"
  });
}

export function emitGlyphFont(outputWoff2Path: string): Buffer {
  const bin = ensureRustCompiler();
  execFileSync(bin, ["font", path.resolve(outputWoff2Path)], {
    cwd: REPO_ROOT
  });
  return fs.readFileSync(outputWoff2Path);
}

export function createDeterministicSourceMap(
  generatedFile: string,
  sourceFile: string
): string {
  const map = {
    version: 3,
    file: generatedFile,
    sources: [sourceFile],
    names: [],
    mappings: "AAAA"
  };
  return JSON.stringify(map) + "\n";
}

export function buildCssArtifacts(
  scssDir: string,
  distDir: string,
  components: readonly ComponentAst[],
  proseFonts?: ProseFonts
): {
  stylesCss: string;
  fontBytes: Buffer;
  fontManifest: FontManifestDoc;
} {
  const indexScss = path.join(scssDir, "index.scss");
  const stylesCss = compileScssFile(indexScss, true);

  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, "styles.css"), stylesCss, "utf8");
  fs.writeFileSync(
    path.join(distDir, "styles.css.map"),
    createDeterministicSourceMap("styles.css", "scss/index.scss"),
    "utf8"
  );

  const cssDir = path.join(distDir, "css");
  fs.mkdirSync(cssDir, { recursive: true });

  // Modular foundation stylesheets (Section 8)
  const foundationPartials: ReadonlyArray<{ id: string; partial: string }> = [
    { id: "reset", partial: "_reset.scss" },
    { id: "tokens", partial: "_tokens.scss" },
    { id: "typography", partial: "_typography.scss" },
    { id: "grid", partial: "_grid.scss" },
    { id: "motion", partial: "_transitions.scss" },
    { id: "utilities", partial: "_utilities.scss" }
  ];

  for (const f of foundationPartials) {
    const css = compileScssFile(
      path.join(scssDir, f.partial),
      true,
      scssDir
    ).replace(/url\((["']?)\.\/fonts\//g, "url($1../fonts/");
    fs.writeFileSync(path.join(cssDir, `${f.id}.css`), css, "utf8");
  }

  const seenCss = new Set<string>();
  const gridCss = fs.readFileSync(path.join(cssDir, "grid.css"), "utf8");
  for (const gridComp of GRID_COMPONENTS) {
    fs.writeFileSync(path.join(cssDir, `${gridComp}.css`), gridCss, "utf8");
    seenCss.add(gridComp);
  }

  // Per-component independent stylesheets
  for (const comp of components) {
    if (seenCss.has(comp.name)) continue;
    seenCss.add(comp.name);
    const kebab = toKebab(comp.name);
    const partialPath = path.join(scssDir, "components", `_${kebab}.scss`);
    if (fs.existsSync(partialPath)) {
      const compCss = compileScssFile(partialPath, true, scssDir);
      fs.writeFileSync(path.join(cssDir, `${comp.name}.css`), compCss, "utf8");
    }
  }

  const fontOut = path.join(distDir, "fonts", "vui-glyphs.woff2");
  const fontBytes = emitGlyphFont(fontOut);
  const fontManifest = emitOptionalFontsArtifacts(distDir, fontBytes, proseFonts);

  return { stylesCss, fontBytes, fontManifest };
}

function extractGlobalTokensUsed(cssText: string): string[] {
  const found = new Set<string>();
  for (const m of cssText.matchAll(/--vui-[a-z0-9-]+/g)) {
    if (m[0]) found.add(m[0]);
  }
  for (const entry of TOKEN_LIST) {
    if (cssText.includes(`$${entry.scssVar}`)) {
      found.add(entry.cssVar);
    }
  }
  return Array.from(found).sort();
}

export function buildTokenManifest(): TokenManifestDoc {
  const domains = Array.from(new Set(TOKEN_LIST.map((t) => t.domain))).sort();
  return {
    schemaVersion: 1,
    version: "1.0.0",
    tokenCount: TOKEN_LIST.length,
    domains,
    tokens: TOKEN_LIST.map((entry) => ({
      path: entry.path,
      domain: entry.domain,
      scssVar: `$${entry.scssVar}`,
      cssVar: entry.cssVar,
      lightValue: entry.lightValue,
      darkValue: entry.darkValue,
      description: entry.description
    })),
    themes: THEME_PRESETS.map((p) => ({
      id: p.id,
      label: p.label,
      colorScheme: p.colorScheme,
      overrideCount: Object.keys(p.overrides).length
    }))
  };
}

export function buildAssetManifest(distDir: string): AssetManifestDoc {
  const walk = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    const out: string[] = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  };

  const files = walk(distDir)
    .map((f) => path.relative(distDir, f).replace(/\\/g, "/"))
    .filter((rel) => rel !== "asset-manifest.json")
    .sort();

  const assets: AssetEntry[] = files.map((rel) => {
    const buf = fs.readFileSync(path.join(distDir, rel));
    const gzipBytes = zlib.gzipSync(buf, { level: 9 }).length;
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    let kind: AssetEntry["kind"] = "manifest";
    if (rel.endsWith(".map")) kind = "sourcemap";
    else if (rel.endsWith(".d.ts")) kind = "declaration";
    else if (rel.startsWith("esm/subpaths/")) kind = "subpath";
    else if (rel.endsWith(".js")) kind = "esm";
    else if (rel.endsWith(".css")) kind = "css";
    else if (rel.endsWith(".scss")) kind = "scss";
    else if (rel.endsWith(".woff2")) kind = "font";
    return {
      path: rel,
      kind,
      bytes: buf.length,
      gzipBytes,
      sha256
    };
  });

  const stylesBuf = fs.readFileSync(path.join(distDir, "styles.css"));
  return {
    schemaVersion: 1,
    version: "1.0.0",
    totalAssets: assets.length,
    aggregateCssBytes: stylesBuf.length,
    aggregateCssGzipBytes: zlib.gzipSync(stylesBuf, { level: 9 }).length,
    assets
  };
}

export interface ExplicitSpecInput {
  readonly name: string;
  readonly tag: string;
  readonly module: string;
  readonly styleProps: ReadonlyArray<{
    readonly name: string;
    readonly values: readonly string[];
  }>;
  readonly scssVars: readonly string[];
  readonly composedComponents?: readonly string[];
}

export function buildAgentManifest(
  components: readonly ComponentAst[],
  explicitSpecs: ReadonlyArray<ExplicitSpecInput>
): { manifest: ManifestDoc; agentMarkdown: string } {
  const byName = new Map<string, ComponentManifestEntry>();
  const directStyleDeps = new Map<string, string[]>();

  const addDirectDeps = (owner: string, deps: readonly string[]): void => {
    if (deps.length === 0) return;
    const prev = directStyleDeps.get(owner) ?? [];
    for (const dep of deps) {
      if (dep !== owner && !prev.includes(dep)) {
        prev.push(dep);
      }
    }
    directStyleDeps.set(owner, prev);
  };

  for (const comp of components) {
    const isBacksExported = explicitSpecs.some((s) => s.name === comp.name);
    if (!comp.exported && !isBacksExported) continue;
    if (comp.baseComponent) {
      addDirectDeps(comp.name, [comp.baseComponent]);
    }
    const kebab = toKebab(comp.name);
    const compTokens = comp.mintedVars.map(
      (mv) => `--vui-${kebab}-${mv.cssProp}`
    );
    const allCss = [
      comp.baseCss,
      ...comp.propRules.map((r) => r.cssBody),
      ...(comp.fragments ?? []).map((f) => f.cssBody)
    ].join("\n");

    byName.set(comp.name, {
      name: comp.name,
      tag: `<${comp.tag}>`,
      namespace: `vui-${kebab}`,
      module: comp.sourceModule,
      importPath: `@susanbdev/ui/${comp.name}`,
      cssAsset: `@susanbdev/ui/css/${comp.name}.css`,
      cssDependencies: [`@susanbdev/ui/css/${comp.name}.css`],
      styleProps: comp.props.map((p) => ({ name: p.name, values: p.values })),
      fragments: (comp.fragments ?? []).map((f) => f.className),
      componentTokens: compTokens,
      globalTokens: extractGlobalTokensUsed(allCss),
      scssVars: comp.mintedVars.map((v) => `$${v.name}`)
    });
  }

  for (const spec of explicitSpecs) {
    if (spec.composedComponents && spec.composedComponents.length > 0) {
      addDirectDeps(spec.name, spec.composedComponents);
    }
    const kebab = toKebab(spec.name);
    const existing = byName.get(spec.name);
    if (existing) {
      byName.set(spec.name, {
        ...existing,
        tag: spec.tag,
        styleProps:
          spec.styleProps.length > 0 ? spec.styleProps : existing.styleProps,
        scssVars: spec.scssVars.length > 0 ? spec.scssVars : existing.scssVars
      });
    } else {
      byName.set(spec.name, {
        name: spec.name,
        tag: spec.tag,
        namespace: `vui-${kebab}`,
        module: spec.module,
        importPath: `@susanbdev/ui/${spec.name}`,
        cssAsset: `@susanbdev/ui/css/${spec.name}.css`,
        cssDependencies: [`@susanbdev/ui/css/${spec.name}.css`],
        styleProps: spec.styleProps,
        fragments: [],
        componentTokens: [],
        globalTokens: [],
        scssVars: spec.scssVars
      });
    }
  }

  const resolveTopologicalCssDeps = (rootCompName: string): readonly string[] => {
    const orderedAssets: string[] = [];
    const visited = new Set<string>();
    const visiting = new Set<string>();

    const visit = (compName: string): void => {
      if (visited.has(compName) || visiting.has(compName)) return;
      if (!byName.has(compName)) return;
      visiting.add(compName);
      for (const dep of directStyleDeps.get(compName) ?? []) {
        visit(dep);
      }
      visiting.delete(compName);
      visited.add(compName);
      const asset = byName.get(compName)!.cssAsset;
      if (!orderedAssets.includes(asset)) {
        orderedAssets.push(asset);
      }
    };

    visit(rootCompName);
    return orderedAssets;
  };

  for (const [name, entry] of byName.entries()) {
    byName.set(name, {
      ...entry,
      cssDependencies: resolveTopologicalCssDeps(name)
    });
  }

  const sorted = Array.from(byName.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  const foundations = [
    { id: "reset", cssAsset: "@susanbdev/ui/css/reset.css", scssPartial: "@susanbdev/ui/scss/_reset.scss" },
    { id: "tokens", cssAsset: "@susanbdev/ui/css/tokens.css", scssPartial: "@susanbdev/ui/scss/_tokens.scss" },
    { id: "typography", cssAsset: "@susanbdev/ui/css/typography.css", scssPartial: "@susanbdev/ui/scss/_typography.scss" },
    { id: "grid", cssAsset: "@susanbdev/ui/css/grid.css", scssPartial: "@susanbdev/ui/scss/_grid.scss" },
    { id: "motion", cssAsset: "@susanbdev/ui/css/motion.css", scssPartial: "@susanbdev/ui/scss/_transitions.scss" },
    { id: "utilities", cssAsset: "@susanbdev/ui/css/utilities.css", scssPartial: "@susanbdev/ui/scss/_utilities.scss" }
  ] as const;

  const manifest: ManifestDoc = {
    schemaVersion: 1,
    version: "1.0.0",
    runtimeStyleBytes: 0,
    tokenCount: TOKEN_LIST.length,
    componentCount: sorted.length,
    foundations,
    components: sorted
  };

  const rows = sorted
    .map((c) => {
      const propsPart =
        c.styleProps.length > 0
          ? `[${c.styleProps.map((p) => p.name).join(",")}]`
          : "";
      const varsSuffix = c.scssVars.length > 0 ? `(${c.scssVars[0]})` : "";
      return `${c.name}:${c.tag}${propsPart}${varsSuffix}`;
    })
    .join("; ");

  const referenceMarkdown = `# @susanbdev/ui API Reference (v1.0)

Imports: \`import { Button, Form, Field, Input } from '@susanbdev/ui'\` or \`import Button from '@susanbdev/ui/Button'\` (auto-retains exact CSS via \`@susanbdev/styled-compiler/vite\` or \`/esbuild\`; manual \`import '@susanbdev/ui/css/Button.css'\` or \`'@susanbdev/ui/styles.css'\` without plugin).
Optional packages: \`@susanbdev/styled\`, \`@susanbdev/lifecycle\`, \`@susanbdev/data\`, \`@susanbdev/contracts\`.
Per-component agent manifests: \`@susanbdev/ui/manifests/<Component>.json\`.
Rules: 0 providers, native HTML props (\`onClick\`, \`disabled\`, \`open\`, \`onClose\`), 0 inline \`style\`, 0 \`dangerouslySetInnerHTML\`, 0 vector tags, \`<IconButton aria-label="...">\` required.
Selectors: kebab-case \`.vui-<component>\`, \`.vui-<component>__<fragment>\`, \`.vui-<component>--<modifier>\`.
Layers: \`@layer vui.reset, vui.tokens, vui.typography, vui.grid, vui.components, vui.transitions, vui.utilities;\`
SCSS: \`@use '@susanbdev/ui/scss' with ($ButtonPaddingX: 10px, $color-accent: #38bdf8);\`

## Primitives (${sorted.length})
${rows}
`;

  return { manifest, agentMarkdown: referenceMarkdown };
}

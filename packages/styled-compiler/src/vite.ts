import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileModule } from "./ast-pass.ts";
import { compileScssInline } from "./css-builder.ts";
import type { ManifestDoc } from "./manifests.ts";
import {
  CASCADE_LAYER_DECLARATION,
  emitComponentScss,
  emitTokensScss,
  emitVariablesScss
} from "./scss-emitter.ts";
import {
  VIRTUAL_LAYERS_CSS_ID,
  extractRetainedStylesheets,
  isInternalOrVendorModule,
  resolveComponentStylesheets,
  type FoundationId
} from "./style-retention.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, path.basename(THIS_DIR) === "dist" ? ".." : "../../..");

export interface VitePluginOptions {
  readonly overrides?: Readonly<Record<string, string>>;
  readonly minify?: boolean;
  readonly foundations?: readonly FoundationId[];
  readonly autoRetainCss?: boolean;
  readonly ssr?: boolean;
  readonly manifest?: ManifestDoc;
}

export interface ViteTransformOptions {
  readonly ssr?: boolean;
}

export interface VitePlugin {
  readonly name: string;
  readonly enforce: "pre";
  transform(
    code: string,
    id: string,
    options?: ViteTransformOptions
  ): { code: string; map: null } | null;
  resolveId(id: string): string | null;
  load(id: string): string | null;
  getRetainedCssAssets(): readonly string[];
  getRetainedComponents(): readonly string[];
}

const VIRTUAL_CSS_ID = "virtual:vespoli-styled.css";
const RESOLVED_VIRTUAL_ID = "\0virtual:vespoli-styled.css";
const RESOLVED_LAYERS_ID = `\0${VIRTUAL_LAYERS_CSS_ID}`;
const MOD_CSS_PREFIX = "virtual:vui-mod-";
const RESOLVED_MOD_CSS_PREFIX = `\0${MOD_CSS_PREFIX}`;

function stripQuery(id: string): string {
  const qIdx = id.indexOf("?");
  return qIdx >= 0 ? id.slice(0, qIdx) : id;
}

function hashModuleId(cleanId: string): string {
  return crypto.createHash("sha256").update(cleanId).digest("hex").slice(0, 16);
}

export function createVitePlugin(options: VitePluginOptions = {}): VitePlugin {
  const baseOverrides = options.overrides ?? {};
  const autoRetainCss = options.autoRetainCss ?? true;
  const moduleConfigs = new Map<string, Map<string, string>>();
  const moduleScss = new Map<string, string>();
  const modHashToId = new Map<string, string>();
  const moduleRetainedComponents = new Map<string, readonly string[]>();

  function buildEffectiveConfigMap(): Map<string, string> {
    const merged = new Map<string, string>(Object.entries(baseOverrides));
    for (const perMod of moduleConfigs.values()) {
      for (const [k, v] of perMod.entries()) {
        merged.set(k, v);
      }
    }
    return merged;
  }

  function compileModulePartialCss(rawPartial: string): string {
    const cleaned = rawPartial.replace(
      /@use\s+["']\.\.\/(?:tokens|variables)["']\s+as\s+\*;\s*/g,
      ""
    );
    const fullScss = `${emitVariablesScss()}\n${cleaned}`;
    return compileScssInline(fullScss, REPO_ROOT, Boolean(options.minify));
  }

  function collectAllRetainedComponents(): readonly string[] {
    const out: string[] = [];
    for (const list of moduleRetainedComponents.values()) {
      for (const comp of list) {
        if (!out.includes(comp)) {
          out.push(comp);
        }
      }
    }
    return out;
  }

  return {
    name: "vespoli-styled",
    enforce: "pre",
    getRetainedComponents(): readonly string[] {
      return collectAllRetainedComponents();
    },
    getRetainedCssAssets(): readonly string[] {
      const comps = collectAllRetainedComponents();
      if (comps.length === 0 && (options.foundations?.length ?? 0) === 0) {
        return [];
      }
      return resolveComponentStylesheets(comps, {
        foundations: options.foundations,
        manifest: options.manifest,
        repoRoot: REPO_ROOT
      });
    },
    resolveId(id: string): string | null {
      const clean = stripQuery(id);
      if (clean === VIRTUAL_CSS_ID) return RESOLVED_VIRTUAL_ID;
      if (clean === VIRTUAL_LAYERS_CSS_ID) return RESOLVED_LAYERS_ID;
      if (clean.startsWith(MOD_CSS_PREFIX) && clean.endsWith(".css")) {
        return `\0${clean}`;
      }
      return null;
    },
    load(id: string): string | null {
      const clean = stripQuery(id);
      if (clean === RESOLVED_LAYERS_ID) {
        return `${CASCADE_LAYER_DECLARATION}\n`;
      }
      if (
        clean.startsWith(RESOLVED_MOD_CSS_PREFIX) &&
        clean.endsWith(".css")
      ) {
        const hash = clean.slice(
          RESOLVED_MOD_CSS_PREFIX.length,
          clean.length - ".css".length
        );
        const ownerId = modHashToId.get(hash);
        const scss = ownerId ? moduleScss.get(ownerId) : undefined;
        if (!scss) return "";
        return compileModulePartialCss(scss);
      }
      if (clean !== RESOLVED_VIRTUAL_ID) {
        return null;
      }
      if (moduleScss.size === 0) {
        return "";
      }
      const partials = Array.from(moduleScss.values())
        .map((s) =>
          s.replace(/@use\s+["']\.\.\/(?:tokens|variables)["']\s+as\s+\*;\s*/g, "")
        )
        .join("\n");
      const tokensInline = emitTokensScss().replace(
        /@use\s+["']\.\/variables["']\s+as\s+\*;\s*/g,
        ""
      );
      const fullScss = `${emitVariablesScss()}\n${tokensInline}\n${partials}`;
      return compileScssInline(fullScss, REPO_ROOT, Boolean(options.minify));
    },
    transform(
      code: string,
      id: string,
      transformOptions?: ViteTransformOptions
    ): { code: string; map: null } | null {
      const cleanId = stripQuery(id);
      if (!/\.(tsx|ts|jsx|js|mts|mjs)$/.test(cleanId)) {
        return null;
      }
      if (isInternalOrVendorModule(cleanId, REPO_ROOT)) {
        return null;
      }

      const isSsr = Boolean(options.ssr || transformOptions?.ssr);
      const retained = autoRetainCss
        ? extractRetainedStylesheets(code, cleanId, {
            foundations: options.foundations,
            manifest: options.manifest,
            repoRoot: REPO_ROOT
          })
        : {
            usedComponents: [] as readonly string[],
            cssAssets: [] as readonly string[],
            injectableCssImports: [] as readonly string[],
            hasAggregateStylesImport: false
          };

      if (retained.usedComponents.length > 0) {
        moduleRetainedComponents.set(cleanId, retained.usedComponents);
      } else {
        moduleRetainedComponents.delete(cleanId);
      }

      const hasStyled = code.includes("@vespoli/styled");
      if (!hasStyled) {
        moduleScss.delete(cleanId);
        moduleConfigs.delete(cleanId);
        if (isSsr || !autoRetainCss || retained.injectableCssImports.length === 0) {
          return null;
        }
        const injectedLines = [
          `import ${JSON.stringify(VIRTUAL_LAYERS_CSS_ID)};`,
          ...retained.injectableCssImports.map(
            (spec) => `import ${JSON.stringify(spec)};`
          )
        ];
        return { code: `${injectedLines.join("\n")}\n${code}`, map: null };
      }

      const configRe =
        /configure\(\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*`([\s\S]*?)`\s*\);?/g;
      const localCfg = new Map<string, string>();
      let cm: RegExpExecArray | null;
      while ((cm = configRe.exec(code)) !== null) {
        if (cm[1] && cm[2]) {
          localCfg.set(cm[1], cm[2]);
        }
      }
      moduleConfigs.set(cleanId, localCfg);
      const cleaned = code.replace(configRe, "");

      const compiled = compileModule(cleaned, cleanId, {
        configOverrides: buildEffectiveConfigMap()
      });
      if (compiled.diagnostics.length > 0) {
        const first = compiled.diagnostics[0]!;
        throw new Error(`${first.code}: ${first.message}`);
      }
      const chunks = compiled.components.map((comp) => emitComponentScss(comp));
      const hash = hashModuleId(cleanId);
      if (chunks.length > 0) {
        moduleScss.set(cleanId, chunks.join("\n"));
        modHashToId.set(hash, cleanId);
      } else {
        moduleScss.delete(cleanId);
        modHashToId.delete(hash);
      }

      if (isSsr || !autoRetainCss) {
        return { code: compiled.esmCode, map: null };
      }

      const cssEdges: string[] = [];
      if (retained.injectableCssImports.length > 0 || chunks.length > 0) {
        cssEdges.push(`import ${JSON.stringify(VIRTUAL_LAYERS_CSS_ID)};`);
      }
      for (const spec of retained.injectableCssImports) {
        cssEdges.push(`import ${JSON.stringify(spec)};`);
      }
      if (chunks.length > 0) {
        cssEdges.push(`import ${JSON.stringify(`${MOD_CSS_PREFIX}${hash}.css`)};`);
      }

      const prefix = cssEdges.length > 0 ? `${cssEdges.join("\n")}\n` : "";
      return { code: `${prefix}${compiled.esmCode}`, map: null };
    }
  };
}

export default createVitePlugin;

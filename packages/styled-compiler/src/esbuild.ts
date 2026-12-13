import crypto from "node:crypto";
import fs from "node:fs";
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
const VIRTUAL_CSS_NS = "vespoli-styled-css";
const MOD_CSS_PREFIX = "virtual:vui-mod-";

export interface EsbuildPluginOptions {
  readonly overrides?: Readonly<Record<string, string>>;
  readonly cssOutfile?: string;
  readonly minify?: boolean;
  readonly injectCssImport?: boolean;
  readonly foundations?: readonly FoundationId[];
  readonly autoRetainCss?: boolean;
  readonly ssr?: boolean;
  readonly manifest?: ManifestDoc;
}

export type EsbuildLoader = "js" | "ts" | "tsx" | "jsx" | "css";

export interface EsbuildBuild {
  initialOptions?: {
    loader?: Record<string, string>;
    outdir?: string;
    outfile?: string;
  };
  onResolve?(
    opts: { filter: RegExp },
    cb: (args: { path: string }) => { path: string; namespace: string } | undefined
  ): void;
  onLoad(
    opts: { filter: RegExp; namespace?: string },
    cb: (
      args: { path: string }
    ) => { contents: string; loader: EsbuildLoader; resolveDir?: string } | undefined
  ): void;
  onEnd?(cb: () => void): void;
}

export interface EsbuildPlugin {
  readonly name: string;
  setup(build: EsbuildBuild): void;
  getCss(): string;
  getRetainedCssAssets(): readonly string[];
  getRetainedComponents(): readonly string[];
}

function hashModuleId(cleanId: string): string {
  return crypto.createHash("sha256").update(cleanId).digest("hex").slice(0, 16);
}

function inferNativeEsbuildLoader(filePath: string): EsbuildLoader {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return "tsx";
  if (lower.endsWith(".jsx")) return "jsx";
  if (lower.endsWith(".ts") || lower.endsWith(".mts")) return "ts";
  return "js";
}

export function createEsbuildPlugin(
  options: EsbuildPluginOptions = {}
): EsbuildPlugin {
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

  function renderCss(): string {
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

  const plugin = {
    name: "vespoli-styled",
    setup(build: EsbuildBuild): void {
      if (build.initialOptions) {
        const hasOutPath = Boolean(
          build.initialOptions.outdir || build.initialOptions.outfile
        );
        build.initialOptions.loader = {
          ".woff2": hasOutPath ? "file" : "dataurl",
          ...(build.initialOptions.loader ?? {})
        };
      }
      const canResolveVirtual = typeof build.onResolve === "function";

      build.onResolve?.(
        { filter: /^virtual:(?:vespoli-styled|vui-layers|vui-mod-[a-f0-9]+)\.css$/ },
        (args) => ({
          path: args.path,
          namespace: VIRTUAL_CSS_NS
        })
      );

      build.onLoad({ filter: /\.(tsx|ts|jsx|js|mts|mjs)$/ }, (args) => {
        const cleanPath = path.resolve(args.path.split("?", 1)[0] ?? args.path);
        if (isInternalOrVendorModule(cleanPath, REPO_ROOT)) {
          return undefined;
        }
        const source = fs.readFileSync(cleanPath, "utf8");
        const resolveDir = path.dirname(cleanPath);

        const retained = autoRetainCss
          ? extractRetainedStylesheets(source, cleanPath, {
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
          moduleRetainedComponents.set(cleanPath, retained.usedComponents);
        } else {
          moduleRetainedComponents.delete(cleanPath);
        }

        const shouldEmitCss =
          !options.ssr &&
          autoRetainCss &&
          (options.injectCssImport ?? canResolveVirtual);

        const hasStyled = source.includes("@vespoli/styled");
        if (!hasStyled) {
          moduleScss.delete(cleanPath);
          moduleConfigs.delete(cleanPath);
          if (!shouldEmitCss || retained.injectableCssImports.length === 0) {
            return undefined;
          }
          const injectedLines = [
            ...(canResolveVirtual
              ? [`import ${JSON.stringify(VIRTUAL_LAYERS_CSS_ID)};`]
              : []),
            ...retained.injectableCssImports.map(
              (spec) => `import ${JSON.stringify(spec)};`
            )
          ];
          return {
            contents: `${injectedLines.join("\n")}\n${source}`,
            loader: inferNativeEsbuildLoader(cleanPath),
            resolveDir
          };
        }

        const configRe =
          /configure\(\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*`([\s\S]*?)`\s*\);?/g;
        const localCfg = new Map<string, string>();
        let cm: RegExpExecArray | null;
        while ((cm = configRe.exec(source)) !== null) {
          if (cm[1] && cm[2]) {
            localCfg.set(cm[1], cm[2]);
          }
        }
        moduleConfigs.set(cleanPath, localCfg);
        const cleaned = source.replace(configRe, "");

        const compiled = compileModule(cleaned, cleanPath, {
          configOverrides: buildEffectiveConfigMap()
        });
        if (compiled.diagnostics.length > 0) {
          const first = compiled.diagnostics[0]!;
          throw new Error(`${first.code}: ${first.message}`);
        }
        const chunks = compiled.components.map((comp) => emitComponentScss(comp));
        const hash = hashModuleId(cleanPath);
        if (chunks.length > 0) {
          moduleScss.set(cleanPath, chunks.join("\n"));
          modHashToId.set(hash, cleanPath);
        } else {
          moduleScss.delete(cleanPath);
          modHashToId.delete(hash);
        }

        const cssEdges: string[] = [];
        if (shouldEmitCss) {
          if (
            canResolveVirtual &&
            (retained.injectableCssImports.length > 0 || chunks.length > 0)
          ) {
            cssEdges.push(`import ${JSON.stringify(VIRTUAL_LAYERS_CSS_ID)};`);
          }
          for (const spec of retained.injectableCssImports) {
            cssEdges.push(`import ${JSON.stringify(spec)};`);
          }
          if (chunks.length > 0) {
            if (canResolveVirtual) {
              cssEdges.push(
                `import ${JSON.stringify(`${MOD_CSS_PREFIX}${hash}.css`)};`
              );
            } else if (options.injectCssImport) {
              cssEdges.push(`import "virtual:vespoli-styled.css";`);
            }
          }
        }

        const injectPrefix = cssEdges.length > 0 ? `${cssEdges.join("\n")}\n` : "";
        return {
          contents: `${injectPrefix}${compiled.esmCode}`,
          loader: "js",
          resolveDir
        };
      });

      if (canResolveVirtual) {
        build.onLoad({ filter: /.*/, namespace: VIRTUAL_CSS_NS }, (args) => {
          if (args.path === VIRTUAL_LAYERS_CSS_ID) {
            return { contents: `${CASCADE_LAYER_DECLARATION}\n`, loader: "css" };
          }
          if (args.path.startsWith(MOD_CSS_PREFIX) && args.path.endsWith(".css")) {
            const hash = args.path.slice(
              MOD_CSS_PREFIX.length,
              args.path.length - ".css".length
            );
            const ownerPath = modHashToId.get(hash);
            const scss = ownerPath ? moduleScss.get(ownerPath) : undefined;
            return {
              contents: scss ? compileModulePartialCss(scss) : "",
              loader: "css"
            };
          }
          return {
            contents: renderCss(),
            loader: "css"
          };
        });
      }

      if (options.cssOutfile) {
        const outTarget = options.cssOutfile;
        build.onEnd?.(() => {
          const css = renderCss();
          fs.mkdirSync(path.dirname(outTarget), { recursive: true });
          fs.writeFileSync(outTarget, css, "utf8");
        });
      }
    }
  };

  Object.defineProperties(plugin, {
    getCss: {
      value: (): string => renderCss(),
      enumerable: false
    },
    getRetainedComponents: {
      value: (): readonly string[] => collectAllRetainedComponents(),
      enumerable: false
    },
    getRetainedCssAssets: {
      value: (): readonly string[] => {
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
      enumerable: false
    }
  });

  return plugin as EsbuildPlugin;
}

export default createEsbuildPlugin;

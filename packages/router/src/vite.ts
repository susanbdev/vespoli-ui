import {
  auditStaticHrefs,
  compileRouteTree,
  emitRouteModule,
  type CompiledTree,
  type FsScanOptions,
  type HrefDiagnostic
} from "./fs.ts";

export interface RouterViteOptions extends FsScanOptions {
  readonly routesDir: string;
  readonly basePath?: string;
  readonly strictHrefs?: boolean;
  readonly virtualId?: string;
}

export interface RouterVitePlugin {
  readonly name: string;
  readonly enforce: "pre";
  resolveId(id: string): string | null;
  load(id: string): string | null;
  handleHotUpdate?(ctx: { readonly file: string }): unknown;
  transform(code: string, id: string): { readonly code: string; readonly map: null } | null;
  getTree(): CompiledTree;
  getDiagnostics(): readonly HrefDiagnostic[];
}

const DEFAULT_VIRTUAL_ID = "virtual:vespoli-router";

function stripQuerySuffix(id: string): string {
  const idx = id.indexOf("?");
  return idx >= 0 ? id.slice(0, idx) : id;
}

function isIgnoredPluginFile(cleanId: string): boolean {
  if (!cleanId || cleanId.startsWith("\0")) return true;
  return /(?:^|[\\/])node_modules(?:[\\/]|$)/.test(cleanId);
}

export function createRouterVitePlugin(
  options: RouterViteOptions
): RouterVitePlugin {
  const virtualId = options.virtualId ?? DEFAULT_VIRTUAL_ID;
  const resolvedVirtualId = "\0" + virtualId;
  const diagnosticsByFile = new Map<string, readonly HrefDiagnostic[]>();
  let cachedTree: CompiledTree | null = null;

  function ensureTree(): CompiledTree {
    if (!cachedTree) {
      cachedTree = compileRouteTree(options.routesDir, options);
    }
    return cachedTree;
  }

  return {
    name: "vespoli-router",
    enforce: "pre",
    resolveId(id: string) {
      if (id === virtualId) return resolvedVirtualId;
      return null;
    },
    load(id: string) {
      if (id !== resolvedVirtualId) return null;
      cachedTree = compileRouteTree(options.routesDir, options);
      return emitRouteModule(cachedTree, {
        basePath: options.basePath,
        importFrom: process.cwd()
      });
    },
    handleHotUpdate(ctx: { readonly file: string }) {
      const tree = ensureTree();
      const normFile = ctx.file.replaceAll("\\", "/");
      const normRoot = tree.rootDir.replaceAll("\\", "/");
      if (normFile === normRoot || normFile.startsWith(normRoot + "/")) {
        cachedTree = null;
        diagnosticsByFile.clear();
      }
      return undefined;
    },
    transform(code: string, id: string) {
      const cleanId = stripQuerySuffix(id);
      if (isIgnoredPluginFile(cleanId)) return null;
      if (!/\.(?:tsx|jsx|ts|js|mts|mjs)$/i.test(cleanId)) return null;
      if (!code.includes("href")) {
        diagnosticsByFile.delete(cleanId);
        return null;
      }
      const tree = ensureTree();
      const found = auditStaticHrefs(code, tree, {
        basePath: options.basePath,
        strict: options.strictHrefs !== false
      });
      if (found.length > 0) {
        diagnosticsByFile.set(cleanId, found);
        const firstError = found.find((d) => d.severity === "error");
        if (firstError && options.strictHrefs !== false) {
          throw new Error(`${cleanId}:${firstError.line}: ${firstError.message}`);
        }
      } else {
        diagnosticsByFile.delete(cleanId);
      }
      return null;
    },
    getTree: ensureTree,
    getDiagnostics: () => [...diagnosticsByFile.values()].flat()
  };
}

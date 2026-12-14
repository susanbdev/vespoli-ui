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
  transform(code: string, id: string): { readonly code: string; readonly map: null } | null;
  getTree(): CompiledTree;
  getDiagnostics(): readonly HrefDiagnostic[];
}

const DEFAULT_VIRTUAL_ID = "virtual:vespoli-router";

export function createRouterVitePlugin(
  options: RouterViteOptions
): RouterVitePlugin {
  const virtualId = options.virtualId ?? DEFAULT_VIRTUAL_ID;
  const resolvedVirtualId = "\0" + virtualId;
  const diagnostics: HrefDiagnostic[] = [];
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
      return emitRouteModule(cachedTree, { basePath: options.basePath });
    },
    transform(code: string, id: string) {
      if (!/\.(?:tsx|jsx|ts|js)$/i.test(id)) return null;
      if (!code.includes("href")) return null;
      const tree = ensureTree();
      const found = auditStaticHrefs(code, tree, {
        basePath: options.basePath,
        strict: options.strictHrefs !== false
      });
      if (found.length > 0) {
        diagnostics.push(...found);
        const firstError = found.find((d) => d.severity === "error");
        if (firstError && options.strictHrefs !== false) {
          throw new Error(`${id}:${firstError.line}: ${firstError.message}`);
        }
      }
      return null;
    },
    getTree: ensureTree,
    getDiagnostics: () => [...diagnostics]
  };
}

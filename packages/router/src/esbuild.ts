import fs from "node:fs";
import {
  auditStaticHrefs,
  compileRouteTree,
  emitRouteModule,
  type CompiledTree,
  type FsScanOptions,
  type HrefDiagnostic
} from "./fs.ts";

export interface RouterEsbuildOptions extends FsScanOptions {
  readonly routesDir: string;
  readonly basePath?: string;
  readonly strictHrefs?: boolean;
  readonly virtualId?: string;
}

export type RouterEsbuildLoader = "js" | "ts" | "tsx" | "jsx";

export interface RouterEsbuildBuild {
  onResolve(
    opts: { readonly filter: RegExp },
    cb: (args: { readonly path: string }) =>
      | { readonly path: string; readonly namespace?: string }
      | undefined
  ): void;
  onLoad(
    opts: { readonly filter: RegExp; readonly namespace?: string },
    cb: (args: { readonly path: string }) =>
      | {
          readonly contents: string;
          readonly loader: RouterEsbuildLoader;
          readonly resolveDir?: string;
        }
      | undefined
  ): void;
}

export interface RouterEsbuildPlugin {
  readonly name: string;
  setup(build: RouterEsbuildBuild): void;
  getTree(): CompiledTree;
  getDiagnostics(): readonly HrefDiagnostic[];
}

const VIRTUAL_NS = "vespoli-router";
const DEFAULT_VIRTUAL_ID = "virtual:vespoli-router";

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isNodeModulePath(filePath: string): boolean {
  return /(?:^|[\\/])node_modules(?:[\\/]|$)/.test(filePath);
}

export function createRouterEsbuildPlugin(
  options: RouterEsbuildOptions
): RouterEsbuildPlugin {
  const virtualId = options.virtualId ?? DEFAULT_VIRTUAL_ID;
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
    setup(build: RouterEsbuildBuild) {
      build.onResolve({ filter: new RegExp(`^${escapeRegExp(virtualId)}$`) }, () => ({
        path: virtualId,
        namespace: VIRTUAL_NS
      }));

      build.onLoad({ filter: /.*/, namespace: VIRTUAL_NS }, () => {
        cachedTree = compileRouteTree(options.routesDir, options);
        return {
          contents: emitRouteModule(cachedTree, { basePath: options.basePath }),
          loader: "js",
          resolveDir: cachedTree.rootDir
        };
      });

      build.onLoad({ filter: /\.(?:tsx|jsx|ts|js|mts|mjs)$/i, namespace: "file" }, (args) => {
        if (isNodeModulePath(args.path)) return undefined;
        if (!fs.existsSync(args.path)) return undefined;
        const code = fs.readFileSync(args.path, "utf8");
        if (!code.includes("href")) {
          diagnosticsByFile.delete(args.path);
          return undefined;
        }
        const tree = ensureTree();
        const found = auditStaticHrefs(code, tree, {
          basePath: options.basePath,
          strict: options.strictHrefs !== false
        });
        if (found.length > 0) {
          diagnosticsByFile.set(args.path, found);
          const firstError = found.find((d) => d.severity === "error");
          if (firstError && options.strictHrefs !== false) {
            throw new Error(`${args.path}:${firstError.line}: ${firstError.message}`);
          }
        } else {
          diagnosticsByFile.delete(args.path);
        }
        return undefined;
      });
    },
    getTree: ensureTree,
    getDiagnostics: () => [...diagnosticsByFile.values()].flat()
  };
}

import type { RouteLocation } from "./url.ts";
import { normalizePathname } from "./url.ts";

export type RouteParamMap = Readonly<Record<string, string | readonly string[]>>;

export interface RouteMeta {
  readonly title?: string;
  readonly description?: string;
  readonly transition?: string;
  readonly [key: string]: unknown;
}

export interface RouteRecord {
  readonly id?: string;
  readonly path: string;
  readonly meta?: RouteMeta;
  readonly component?: unknown;
  readonly layouts?: readonly unknown[];
  readonly templates?: readonly unknown[];
  readonly loading?: unknown;
  readonly error?: unknown;
  readonly notFound?: unknown;
  readonly assets?: readonly unknown[];
  readonly load?: (args: RouteLoadArgs) => unknown | Promise<unknown>;
  readonly onRouteTransitionStart?: unknown;
  readonly onPreAnimationTransitionStart?: unknown;
  readonly onPreAnimationTransitionEnd?: unknown;
  readonly onTransitionAnimationStart?: unknown;
  readonly onTransitionAnimationEnd?: unknown;
  readonly onRouteTransitionEnd?: unknown;
}

export interface RouteLoadArgs {
  readonly params: RouteParamMap;
  readonly location: RouteLocation;
  readonly signal: AbortSignal;
  readonly fetchJson: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
}

export interface RouteNode {
  readonly staticChildren: Map<string, RouteNode>;
  dynamicChild: RouteNode | null;
  dynamicParam: string | null;
  catchAllChild: RouteNode | null;
  catchAllParam: string | null;
  optionalCatchAllChild: RouteNode | null;
  optionalCatchAllParam: string | null;
  route: RouteRecord | null;
}

export interface RouteTrie {
  readonly root: RouteNode;
  readonly routes: readonly RouteRecord[];
}

export interface RouteMatch {
  readonly id: string;
  readonly pattern: string;
  readonly pathname: string;
  readonly params: RouteParamMap;
  readonly route: RouteRecord;
  readonly meta: RouteMeta;
  readonly layouts: readonly unknown[];
}

const BANNED_PARAM_NAMES = new Set(["__proto__", "constructor", "prototype"]);

type ParsedSegment =
  | { readonly kind: "static"; readonly value: string }
  | { readonly kind: "dynamic"; readonly name: string }
  | { readonly kind: "catch-all"; readonly name: string }
  | { readonly kind: "optional-catch-all"; readonly name: string };

function createNode(): RouteNode {
  return {
    staticChildren: new Map(),
    dynamicChild: null,
    dynamicParam: null,
    catchAllChild: null,
    catchAllParam: null,
    optionalCatchAllChild: null,
    optionalCatchAllParam: null,
    route: null
  };
}

function parsePatternSegments(pattern: string): ParsedSegment[] {
  const norm = normalizePathname(pattern, "never");
  if (norm === "/") return [];
  const rawSegments = norm.slice(1).split("/");
  const parsed: ParsedSegment[] = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i]!;
    if (!seg) continue;
    const isLast = i === rawSegments.length - 1;
    let entry: ParsedSegment;

    if (seg.startsWith("[[...") && seg.endsWith("]]")) {
      const name = seg.slice(5, -2);
      if (!isLast) {
        throw new Error(`Optional catch-all '${seg}' must be the final segment in '${pattern}'`);
      }
      entry = { kind: "optional-catch-all", name };
    } else if (seg.startsWith("[...") && seg.endsWith("]")) {
      const name = seg.slice(4, -1);
      if (!isLast) {
        throw new Error(`Catch-all '${seg}' must be the final segment in '${pattern}'`);
      }
      entry = { kind: "catch-all", name };
    } else if (seg.startsWith("[") && seg.endsWith("]")) {
      entry = { kind: "dynamic", name: seg.slice(1, -1) };
    } else if (seg.startsWith("*")) {
      if (!isLast) {
        throw new Error(`Catch-all '${seg}' must be the final segment in '${pattern}'`);
      }
      const optional = seg.endsWith("?");
      const name = optional ? seg.slice(1, -1) : seg.slice(1);
      entry = { kind: optional ? "optional-catch-all" : "catch-all", name };
    } else if (seg.startsWith(":")) {
      entry = { kind: "dynamic", name: seg.slice(1) };
    } else {
      entry = { kind: "static", value: seg };
    }

    if (entry.kind !== "static") {
      if (!entry.name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.name) || BANNED_PARAM_NAMES.has(entry.name)) {
        throw new Error(`Invalid route parameter name '${entry.name}' in '${pattern}'`);
      }
    }
    parsed.push(entry);
  }
  return parsed;
}

export function compileTrie(routes: readonly RouteRecord[]): RouteTrie {
  const root = createNode();
  const seenParamsPerRoute = new Set<string>();

  for (const route of routes) {
    const segments = parsePatternSegments(route.path);
    seenParamsPerRoute.clear();
    let cursor = root;

    for (const seg of segments) {
      if (seg.kind === "static") {
        let child = cursor.staticChildren.get(seg.value);
        if (!child) {
          child = createNode();
          cursor.staticChildren.set(seg.value, child);
        }
        cursor = child;
        continue;
      }

      if (seenParamsPerRoute.has(seg.name)) {
        throw new Error(`Duplicate route parameter '${seg.name}' in '${route.path}'`);
      }
      seenParamsPerRoute.add(seg.name);

      if (seg.kind === "dynamic") {
        if (cursor.dynamicChild) {
          if (cursor.dynamicParam !== seg.name) {
            throw new Error(
              `Colliding dynamic parameter '${seg.name}' vs '${cursor.dynamicParam}' at '${route.path}'`
            );
          }
          cursor = cursor.dynamicChild;
        } else {
          const child = createNode();
          cursor.dynamicChild = child;
          cursor.dynamicParam = seg.name;
          cursor = child;
        }
        continue;
      }

      if (seg.kind === "catch-all") {
        if (cursor.catchAllChild) {
          if (cursor.catchAllParam !== seg.name) {
            throw new Error(
              `Colliding catch-all parameter '${seg.name}' vs '${cursor.catchAllParam}' at '${route.path}'`
            );
          }
          cursor = cursor.catchAllChild;
        } else {
          const child = createNode();
          cursor.catchAllChild = child;
          cursor.catchAllParam = seg.name;
          cursor = child;
        }
        continue;
      }

      if (cursor.route !== null) {
        throw new Error(
          `Colliding route '${route.path}' conflicts with existing route '${cursor.route.path}'`
        );
      }
      if (cursor.optionalCatchAllChild) {
        if (cursor.optionalCatchAllParam !== seg.name) {
          throw new Error(
            `Colliding optional catch-all '${seg.name}' vs '${cursor.optionalCatchAllParam}' at '${route.path}'`
          );
        }
        cursor = cursor.optionalCatchAllChild;
      } else {
        const child = createNode();
        cursor.optionalCatchAllChild = child;
        cursor.optionalCatchAllParam = seg.name;
        cursor = child;
      }
    }

    if (cursor.route !== null) {
      throw new Error(`Duplicate route definition for pattern '${route.path}'`);
    }
    if (cursor.optionalCatchAllChild?.route !== null && cursor.optionalCatchAllChild?.route !== undefined) {
      throw new Error(
        `Colliding route '${route.path}' conflicts with optional catch-all '${cursor.optionalCatchAllChild.route.path}'`
      );
    }
    cursor.route = route;
  }

  return { root, routes: [...routes] };
}

function decodePathSegments(pathname: string): string[] | null {
  const norm = normalizePathname(pathname, "never");
  if (norm === "/") return [];
  const raw = norm.slice(1).split("/");
  const out: string[] = [];
  for (const part of raw) {
    try {
      out.push(decodeURIComponent(part));
    } catch {
      return null;
    }
  }
  return out;
}

function searchNode(
  node: RouteNode,
  segments: readonly string[],
  index: number,
  params: Record<string, string | readonly string[]>
): RouteRecord | null {
  if (index === segments.length) {
    if (node.route) return node.route;
    if (node.optionalCatchAllChild?.route) {
      return node.optionalCatchAllChild.route;
    }
    return null;
  }

  const current = segments[index]!;

  // 1. Static segment precedence
  const staticNext = node.staticChildren.get(current);
  if (staticNext) {
    const matched = searchNode(staticNext, segments, index + 1, params);
    if (matched) return matched;
  }

  // 2. Dynamic segment precedence
  if (node.dynamicChild && node.dynamicParam) {
    const paramName = node.dynamicParam;
    params[paramName] = current;
    const matched = searchNode(node.dynamicChild, segments, index + 1, params);
    if (matched) return matched;
    delete params[paramName];
  }

  // 3. Required catch-all precedence (>= 1 remaining segment)
  if (node.catchAllChild?.route && node.catchAllParam) {
    params[node.catchAllParam] = Object.freeze(segments.slice(index));
    return node.catchAllChild.route;
  }

  // 4. Optional catch-all precedence
  if (node.optionalCatchAllChild?.route && node.optionalCatchAllParam) {
    params[node.optionalCatchAllParam] = Object.freeze(segments.slice(index));
    return node.optionalCatchAllChild.route;
  }

  return null;
}

export function matchRoute(trie: RouteTrie, pathname: string): RouteMatch | null {
  const segments = decodePathSegments(pathname);
  if (segments === null) return null;

  const params = Object.create(null) as Record<string, string | readonly string[]>;
  const matched = searchNode(trie.root, segments, 0, params);
  if (!matched) return null;

  const frozenParams = Object.freeze(params) as RouteParamMap;
  return Object.freeze({
    id: matched.id ?? matched.path,
    pattern: normalizePathname(matched.path, "never"),
    pathname: normalizePathname(pathname, "never"),
    params: frozenParams,
    route: matched,
    meta: Object.freeze({ ...(matched.meta ?? {}) }),
    layouts: Object.freeze([...(matched.layouts ?? [])])
  });
}

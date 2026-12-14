export type TrailingMode = "preserve" | "always" | "never";

export type QueryValueInput =
  | string
  | number
  | boolean
  | readonly (string | number | boolean)[]
  | null
  | undefined;

export interface RouteLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly href: string;
  readonly state: unknown;
  readonly key: string;
}

export interface HrefOptions {
  readonly basePath?: string;
  readonly trailingSlash?: TrailingMode;
  readonly hash?: string;
}

const DEFAULT_ORIGIN = "https://router.local";
const MAX_URL_LENGTH = 16384;
const UNSAFE_SCHEME_RE = /^(?:javascript|data|vbscript|file|blob):/i;

function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 31 || code === 127) continue;
    out += input[i];
  }
  return out.trim();
}

export function normalizeBasePath(basePath?: string): string {
  if (!basePath) return "";
  const cleaned = stripControlChars(basePath);
  if (!cleaned || cleaned === "/") return "";
  const trimmed = cleaned.replace(/^\/+|\/+$/g, "");
  if (!trimmed || trimmed.includes("\\")) return "";
  return "/" + trimmed;
}

export function normalizePathname(
  pathname: string,
  trailingSlash: TrailingMode = "never"
): string {
  const raw = stripControlChars(pathname).replace(/\/{2,}/g, "/");
  if (!raw || raw === "/") return "/";
  const withLead = raw.startsWith("/") ? raw : "/" + raw;
  if (trailingSlash === "always") {
    return withLead.endsWith("/") ? withLead : withLead + "/";
  }
  if (trailingSlash === "never") {
    const stripped = withLead.replace(/\/+$/, "");
    return stripped || "/";
  }
  return withLead;
}

export function stripBasePath(pathname: string, basePath?: string): string | null {
  const base = normalizeBasePath(basePath);
  const norm = normalizePathname(pathname, "preserve");
  if (!base) return norm;
  if (norm === base) return "/";
  if (norm.startsWith(base + "/")) {
    const rest = norm.slice(base.length);
    return rest || "/";
  }
  return null;
}

export function applyBasePath(pathname: string, basePath?: string): string {
  const base = normalizeBasePath(basePath);
  const norm = normalizePathname(pathname, "preserve");
  if (!base) return norm;
  if (norm === "/") return base;
  return base + norm;
}

export function sanitizeRouteUrl(
  rawInput: string,
  baseOrigin: string = DEFAULT_ORIGIN
): string | null {
  if (typeof rawInput !== "string" || rawInput.length > MAX_URL_LENGTH) {
    return null;
  }
  const stripped = stripControlChars(rawInput);
  if (!stripped) return null;

  const compactScheme = stripped.replace(/\s+/g, "");
  if (UNSAFE_SCHEME_RE.test(compactScheme)) {
    return null;
  }
  if (stripped.startsWith("//") || stripped.startsWith("/\\") || stripped.startsWith("\\")) {
    return null;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(baseOrigin).origin;
  } catch {
    return null;
  }

  try {
    const url = new URL(stripped, parsedOrigin);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    if (url.origin !== parsedOrigin) {
      return null;
    }
    const pathPart = url.pathname.replace(/\/{2,}/g, "/");
    if (!pathPart.startsWith("/") || pathPart.startsWith("//") || pathPart.startsWith("/\\")) {
      return null;
    }
    return pathPart + url.search + url.hash;
  } catch {
    return null;
  }
}

export function parseLocation(
  input: string,
  options: {
    readonly basePath?: string;
    readonly baseOrigin?: string;
    readonly state?: unknown;
    readonly key?: string;
    readonly trailingSlash?: TrailingMode;
  } = {}
): RouteLocation {
  const origin = options.baseOrigin ?? DEFAULT_ORIGIN;
  const safe = sanitizeRouteUrl(input, origin);
  if (!safe) {
    throw new Error("Unsafe or cross-origin route URL");
  }
  const parsed = new URL(safe, origin);
  const stripped = stripBasePath(parsed.pathname, options.basePath) ?? "/";
  const pathname = normalizePathname(stripped, options.trailingSlash ?? "preserve");
  const search = parsed.search;
  const hash = parsed.hash;
  const fullPath = applyBasePath(pathname, options.basePath);
  return Object.freeze({
    pathname,
    search,
    hash,
    href: fullPath + search + hash,
    state: options.state ?? null,
    key: options.key ?? "initial"
  });
}

export function serializeQueryPairs(
  query?: Readonly<Record<string, QueryValueInput>>
): string {
  if (!query) return "";
  const keys = Object.keys(query).sort();
  const params = new URLSearchParams();
  for (const key of keys) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    const raw = query[key];
    if (raw === null || raw === undefined) continue;
    if (Array.isArray(raw)) {
      for (const item of raw) {
        params.append(key, String(item));
      }
      continue;
    }
    params.append(key, String(raw));
  }
  const encoded = params.toString();
  return encoded ? "?" + encoded : "";
}

export function buildHref(
  pattern: string,
  params: Readonly<Record<string, string | number | readonly string[] | undefined>> = {},
  query?: Readonly<Record<string, QueryValueInput>>,
  options: HrefOptions = {}
): string {
  const rawSegments = pattern.split("/").filter((seg) => seg.length > 0);
  const outSegments: string[] = [];

  for (const seg of rawSegments) {
    if (seg.startsWith("[[...") && seg.endsWith("]]")) {
      const name = seg.slice(5, -2);
      const val = params[name];
      if (val !== undefined) {
        const list = Array.isArray(val) ? val : String(val).split("/").filter(Boolean);
        for (const item of list) {
          outSegments.push(encodeURIComponent(String(item)));
        }
      }
      continue;
    }
    if (seg.startsWith("[...") && seg.endsWith("]")) {
      const name = seg.slice(4, -1);
      const val = params[name];
      const list = Array.isArray(val)
        ? val
        : val !== undefined
          ? String(val).split("/").filter(Boolean)
          : [];
      if (list.length === 0) {
        throw new Error(`Missing required catch-all route parameter '${name}'`);
      }
      for (const item of list) {
        outSegments.push(encodeURIComponent(String(item)));
      }
      continue;
    }
    if (seg.startsWith("[") && seg.endsWith("]")) {
      const name = seg.slice(1, -1);
      const val = params[name];
      if (val === undefined || Array.isArray(val)) {
        throw new Error(`Missing required route parameter '${name}'`);
      }
      outSegments.push(encodeURIComponent(String(val)));
      continue;
    }
    if (seg.startsWith("*")) {
      const optional = seg.endsWith("?");
      const name = optional ? seg.slice(1, -1) : seg.slice(1);
      const val = params[name];
      const list = Array.isArray(val)
        ? val
        : val !== undefined
          ? String(val).split("/").filter(Boolean)
          : [];
      if (!optional && list.length === 0) {
        throw new Error(`Missing required catch-all route parameter '${name}'`);
      }
      for (const item of list) {
        outSegments.push(encodeURIComponent(String(item)));
      }
      continue;
    }
    if (seg.startsWith(":")) {
      const name = seg.slice(1);
      const val = params[name];
      if (val === undefined || Array.isArray(val)) {
        throw new Error(`Missing required route parameter '${name}'`);
      }
      outSegments.push(encodeURIComponent(String(val)));
      continue;
    }
    outSegments.push(encodeURIComponent(decodeSafe(seg)));
  }

  const rawPath = "/" + outSegments.join("/");
  const normalized = normalizePathname(rawPath, options.trailingSlash ?? "never");
  const fullPath = applyBasePath(normalized, options.basePath);
  const search = serializeQueryPairs(query);
  let hash = "";
  if (options.hash) {
    const cleanHash = stripControlChars(options.hash);
    if (cleanHash) {
      hash = cleanHash.startsWith("#") ? cleanHash : "#" + cleanHash;
    }
  }
  const result = fullPath + search + hash;
  if (result.startsWith("//") || result.startsWith("/\\")) {
    throw new Error("Constructed href must remain canonical root-relative");
  }
  return result;
}

function decodeSafe(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

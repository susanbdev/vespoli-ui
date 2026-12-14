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
const BANNED_PARAM_NAMES = new Set(["__proto__", "constructor", "prototype"]);

function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 31 || code === 127) continue;
    out += input[i];
  }
  return out.trim();
}

function splitUrlSuffix(input: string): {
  readonly pathPart: string;
  readonly suffix: string;
} {
  const qIdx = input.indexOf("?");
  const hIdx = input.indexOf("#");
  let cut = -1;
  if (qIdx >= 0 && hIdx >= 0) {
    cut = Math.min(qIdx, hIdx);
  } else if (qIdx >= 0) {
    cut = qIdx;
  } else if (hIdx >= 0) {
    cut = hIdx;
  }
  if (cut < 0) return { pathPart: input, suffix: "" };
  return { pathPart: input.slice(0, cut), suffix: input.slice(cut) };
}

function encodeSafeSegment(raw: string, name: string): string {
  const value = stripControlChars(raw);
  if (!value || value === "." || value === "..") {
    throw new Error(`Invalid route parameter segment for '${name}'`);
  }
  return encodeURIComponent(value);
}

function readOwnParam(
  params: Readonly<Record<string, string | number | readonly string[] | undefined>>,
  name: string
): string | number | readonly string[] | undefined {
  if (BANNED_PARAM_NAMES.has(name)) {
    throw new Error(`Forbidden route parameter name '${name}'`);
  }
  if (!Object.prototype.hasOwnProperty.call(params, name)) {
    return undefined;
  }
  return params[name];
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
  const { pathPart } = splitUrlSuffix(pathname);
  const norm = normalizePathname(pathPart, "preserve");
  if (!base) return norm;
  if (norm === base) return "/";
  if (norm.startsWith(base + "/")) {
    const rest = norm.slice(base.length);
    return rest || "/";
  }
  return null;
}

export function applyBasePath(urlOrPath: string, basePath?: string): string {
  const base = normalizeBasePath(basePath);
  const { pathPart, suffix } = splitUrlSuffix(urlOrPath);
  const norm = normalizePathname(pathPart, "preserve");
  if (!base) return norm + suffix;
  if (norm === base || norm.startsWith(base + "/")) {
    return norm + suffix;
  }
  if (norm === "/") return base + suffix;
  return base + norm + suffix;
}

export function sanitizeRouteUrl(
  rawInput: string,
  baseOrigin: string = DEFAULT_ORIGIN,
  currentHref?: string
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
  let resolveBase: string;
  try {
    parsedOrigin = new URL(baseOrigin).origin;
    if (currentHref) {
      const cleanCurrent = stripControlChars(currentHref);
      const currentUrl = new URL(cleanCurrent, parsedOrigin);
      resolveBase = currentUrl.origin === parsedOrigin ? currentUrl.href : parsedOrigin;
    } else {
      resolveBase = parsedOrigin;
    }
  } catch {
    return null;
  }

  try {
    const url = new URL(stripped, resolveBase);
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
    readonly requireBasePath?: boolean;
  } = {}
): RouteLocation {
  const origin = options.baseOrigin ?? DEFAULT_ORIGIN;
  const safe = sanitizeRouteUrl(input, origin);
  if (!safe) {
    throw new Error("Unsafe or cross-origin route URL");
  }
  const parsed = new URL(safe, origin);
  const normBase = normalizeBasePath(options.basePath);
  const stripped = stripBasePath(parsed.pathname, normBase);
  if (normBase && stripped === null && options.requireBasePath) {
    throw new Error(`Route URL '${parsed.pathname}' is outside basePath '${normBase}'`);
  }
  const routePath = stripped ?? parsed.pathname;
  const pathname = normalizePathname(routePath, options.trailingSlash ?? "preserve");
  const search = parsed.search;
  const hash = parsed.hash;
  const fullPath = applyBasePath(pathname, normBase);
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
    if (BANNED_PARAM_NAMES.has(key)) {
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
      const val = readOwnParam(params, name);
      if (val !== undefined) {
        const list = Array.isArray(val) ? val : String(val).split("/").filter(Boolean);
        for (const item of list) {
          outSegments.push(encodeSafeSegment(String(item), name));
        }
      }
      continue;
    }
    if (seg.startsWith("[...") && seg.endsWith("]")) {
      const name = seg.slice(4, -1);
      const val = readOwnParam(params, name);
      const list = Array.isArray(val)
        ? val
        : val !== undefined
          ? String(val).split("/").filter(Boolean)
          : [];
      if (list.length === 0) {
        throw new Error(`Missing required catch-all route parameter '${name}'`);
      }
      for (const item of list) {
        outSegments.push(encodeSafeSegment(String(item), name));
      }
      continue;
    }
    if (seg.startsWith("[") && seg.endsWith("]")) {
      const name = seg.slice(1, -1);
      const val = readOwnParam(params, name);
      if (val === undefined || Array.isArray(val)) {
        throw new Error(`Missing required route parameter '${name}'`);
      }
      outSegments.push(encodeSafeSegment(String(val), name));
      continue;
    }
    if (seg.startsWith("*")) {
      const optional = seg.endsWith("?");
      const name = optional ? seg.slice(1, -1) : seg.slice(1);
      const val = readOwnParam(params, name);
      const list = Array.isArray(val)
        ? val
        : val !== undefined
          ? String(val).split("/").filter(Boolean)
          : [];
      if (!optional && list.length === 0) {
        throw new Error(`Missing required catch-all route parameter '${name}'`);
      }
      for (const item of list) {
        outSegments.push(encodeSafeSegment(String(item), name));
      }
      continue;
    }
    if (seg.startsWith(":")) {
      const name = seg.slice(1);
      const val = readOwnParam(params, name);
      if (val === undefined || Array.isArray(val)) {
        throw new Error(`Missing required route parameter '${name}'`);
      }
      outSegments.push(encodeSafeSegment(String(val), name));
      continue;
    }
    const decoded = decodeSafe(seg);
    if (decoded === "." || decoded === "..") {
      throw new Error(`Dot-segment '${seg}' is forbidden in route pattern '${pattern}'`);
    }
    outSegments.push(encodeURIComponent(decoded));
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

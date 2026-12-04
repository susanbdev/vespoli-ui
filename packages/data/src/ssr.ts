import {
  QueryClient,
  dehydrate,
  hydrate,
  type DehydratedState,
  type QueryClientConfig
} from "@tanstack/react-query";

export const SSR_PRIVATE_CACHE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie, Authorization"
});

export interface SSRQueryClientOptions {
  readonly staleTime?: number;
  readonly gcTime?: number;
  readonly config?: QueryClientConfig;
}

/**
 * Creates a strictly request-scoped QueryClient for server/edge rendering.
 * Never share a QueryClient across concurrent SSR requests.
 */
export function createSSRQueryClient(options?: SSRQueryClientOptions): QueryClient {
  return new QueryClient({
    ...options?.config,
    defaultOptions: {
      ...options?.config?.defaultOptions,
      queries: {
        staleTime: options?.staleTime ?? 30_000,
        gcTime: options?.gcTime ?? Number.POSITIVE_INFINITY,
        retry: false,
        refetchOnWindowFocus: false,
        ...options?.config?.defaultOptions?.queries
      },
      mutations: {
        retry: false,
        ...options?.config?.defaultOptions?.mutations
      }
    }
  });
}

/**
 * Dehydrates only resolved queries, stripping error stacks and in-flight promises
 * so internal diagnostics or ambient failure state never leak into HTML payloads.
 */
export function dehydrateSafe(queryClient: QueryClient): DehydratedState {
  return dehydrate(queryClient, {
    shouldDehydrateQuery: (query) => query.state.status === "success",
    shouldDehydrateMutation: () => false
  });
}

const HTML_UNSAFE_JSON_CHARS = /[<>&\u2028\u2029]/g;
const HTML_SAFE_ESCAPES: Readonly<Record<string, string>> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029"
};

/**
 * Serializes dehydrated state into an XSS-hardened JSON string safe for embedding
 * inside `<script type="application/json">` without inline script execution.
 */
export function serializeHydrationState(state: DehydratedState): string {
  const raw = JSON.stringify(state);
  return raw.replace(HTML_UNSAFE_JSON_CHARS, (ch) => HTML_SAFE_ESCAPES[ch] ?? ch);
}

/**
 * Safely parses a serialized hydration payload while blocking prototype-pollution keys.
 */
export function parseHydrationState(serialized: string): DehydratedState {
  const parsed = JSON.parse(serialized, (key, value: unknown) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return undefined;
    }
    return value;
  }) as unknown;

  if (
    parsed === null ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as { queries?: unknown }).queries)
  ) {
    throw new Error("Invalid dehydrated query state payload");
  }
  return parsed as DehydratedState;
}

export function hydrateSafe(queryClient: QueryClient, serialized: string): void {
  const state = parseHydrationState(serialized);
  hydrate(queryClient, state);
}

import React, { StrictMode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { createSchemaValidator, defineRoute, s, toEndpointContract } from "@vespoli/contracts";
import {
  SSR_PRIVATE_CACHE_HEADERS,
  createDataClient,
  createSSRQueryClient,
  dehydrateSafe,
  endpointQueryOptions,
  serializeHydrationState
} from "@vespoli/data";
import {
  ShowcaseApp,
  type ShowcaseDeploymentItem,
  type ShowcaseProps,
  type ShowcaseThemeId
} from "./showcase.tsx";

const VALID_THEMES = new Set<ShowcaseThemeId>([
  "verdant",
  "editorial",
  "expressive",
  "dense"
]);

const EdgeDeploymentsListSchema = s.array(
  s.object({
    id: s.string(),
    service: s.string(),
    environment: s.enum(["staging", "production"]),
    status: s.enum(["active", "paused", "archived"]),
    notes: s.nullable(s.string())
  })
);

const listEdgeDeploymentsEndpoint = toEndpointContract(
  defineRoute({
    operationId: "listEdgeDeployments",
    method: "GET",
    path: "/api/deployments",
    summary: "Fetch edge deployments for SSR showcase.",
    responses: {
      200: {
        description: "Deployment list",
        schema: EdgeDeploymentsListSchema
      }
    }
  })
);

export const STRICT_SHOWCASE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'"
].join("; ");

export interface EdgeSsrOptions {
  readonly apiOrigin?: string;
  readonly fetchImpl?: typeof fetch;
  readonly staticAssets?: Readonly<
    Record<string, { readonly body: string | ArrayBuffer; readonly contentType: string }>
  >;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function handleEdgeShowcaseRequest(
  request: Request,
  options?: EdgeSsrOptions
): Promise<Response> {
  const url = new URL(request.url);

  // Built-in local JSON endpoint inside the Worker for self-contained workerd conformance
  if (url.pathname === "/api/deployments") {
    const viewer = request.headers.get("x-vui-viewer") ?? "public";
    const items: ShowcaseDeploymentItem[] = [
      {
        id: "dep_edge_01",
        service: `vespoli-edge-${viewer}`,
        environment: "production",
        status: "active",
        notes: "Rendered via Web Streams renderToReadableStream"
      },
      {
        id: "dep_edge_02",
        service: "vespoli-contracts-gate",
        environment: "staging",
        status: "paused",
        notes: null
      }
    ];
    return new Response(JSON.stringify(items), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store"
      }
    });
  }

  // Optional static asset serving (styles.css, showcase-client.js, fonts)
  const asset = options?.staticAssets?.[url.pathname];
  if (asset) {
    return new Response(asset.body, {
      status: 200,
      headers: {
        "Content-Type": asset.contentType,
        "Cache-Control": "public, max-age=31536000, immutable"
      }
    });
  }

  const rawTheme = url.searchParams.get("theme") ?? "verdant";
  const theme: ShowcaseThemeId = VALID_THEMES.has(rawTheme as ShowcaseThemeId)
    ? (rawTheme as ShowcaseThemeId)
    : "verdant";
  const dark =
    url.searchParams.get("dark") === "1" || theme === "dense";
  const isPersonalized =
    Boolean(request.headers.get("authorization")) ||
    Boolean(request.headers.get("cookie")) ||
    Boolean(request.headers.get("x-vui-viewer")) ||
    url.searchParams.get("personalized") === "1";

  // Request-isolated QueryClient (zero cross-request leakage)
  const queryClient = createSSRQueryClient();
  const validator = createSchemaValidator();

  const internalFetch: typeof fetch =
    options?.fetchImpl ??
    (async (input, init) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith(url.origin)) {
        const subReq = new Request(target, {
          ...init,
          headers: {
            ...(init?.headers as Record<string, string> | undefined),
            ...(request.headers.get("x-vui-viewer")
              ? { "x-vui-viewer": request.headers.get("x-vui-viewer")! }
              : {})
          }
        });
        return handleEdgeShowcaseRequest(subReq, options);
      }
      return fetch(input, init);
    });

  const dataClient = createDataClient({
    baseUrl: options?.apiOrigin ?? url.origin,
    fetchImpl: internalFetch,
    validator,
    requireContractValidation: true
  });

  const deployments = await queryClient.fetchQuery(
    endpointQueryOptions(
      dataClient,
      listEdgeDeploymentsEndpoint,
      {},
      { queryKey: ["edge-deployments", request.headers.get("x-vui-viewer") ?? "public"] }
    )
  );

  const showcaseProps: ShowcaseProps = {
    initialTheme: theme,
    initialDark: dark,
    initialDeployments: deployments
  };

  const serializedQueryState = serializeHydrationState(dehydrateSafe(queryClient));
  queryClient.clear();
  const serializedProps = JSON.stringify(showcaseProps).replace(
    /[<>&\u2028\u2029]/g,
    (ch) =>
      ch === "<"
        ? "\\u003c"
        : ch === ">"
          ? "\\u003e"
          : ch === "&"
            ? "\\u0026"
            : ch === "\u2028"
              ? "\\u2028"
              : "\\u2029"
  );

  const reactStream = await renderToReadableStream(
    <StrictMode>
      <ShowcaseApp {...showcaseProps} />
    </StrictMode>
  );

  const encoder = new TextEncoder();
  const scheme = dark ? "dark" : "light";
  const prefixHtml = [
    "<!DOCTYPE html>",
    `<html lang="en" data-vui-theme="${escapeHtmlAttr(theme)}" data-theme="${scheme}">`,
    "<head>",
    '  <meta charset="utf-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />',
    "  <title>Vespoli UI V1 -- Agent-Native React Component Library</title>",
    '  <link rel="stylesheet" href="/styles.css" />',
    "</head>",
    "<body>",
    '  <div id="vui-showcase-root">'
  ].join("\n");

  const suffixHtml = [
    "</div>",
    `  <script type="application/json" id="vui-hydration-data">${serializedQueryState}</script>`,
    `  <script type="application/json" id="vui-showcase-props">${serializedProps}</script>`,
    '  <script type="module" src="/showcase-client.js"></script>',
    "</body>",
    "</html>\n"
  ].join("\n");

  const fullStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(prefixHtml));
      const reader = reactStream.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) controller.enqueue(value);
        }
        controller.enqueue(encoder.encode(suffixHtml));
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        reader.releaseLock();
      }
    }
  });

  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": STRICT_SHOWCASE_CSP,
    "X-Content-Type-Options": "nosniff"
  });

  if (isPersonalized) {
    for (const [k, v] of Object.entries(SSR_PRIVATE_CACHE_HEADERS)) {
      headers.set(k, v);
    }
  } else {
    headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  }

  return new Response(fullStream, {
    status: 200,
    headers
  });
}

export default {
  async fetch(request: Request): Promise<Response> {
    return handleEdgeShowcaseRequest(request);
  }
};

import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import * as esbuild from "esbuild";
import {
  SchemaValidationError,
  computeContractDigest,
  createSchemaValidator,
  emitOpenApiDocument,
  s,
  sha256Hex
} from "@susanbdev/contracts";
import {
  UnsupportedContractFeatureError,
  compileStandaloneValidatorRegistry,
  generateTypeScriptBindings,
  verifyWithOpenApiTypescript
} from "@susanbdev/contracts/codegen";
import {
  REFERENCE_API_CONTRACT,
  REFERENCE_ENDPOINTS,
  diffOpenApiContracts,
  startReferenceApiServer,
  type OpenApiDocument
} from "@susanbdev/contracts/conformance";
import {
  ContractValidationError,
  HttpStatusError,
  RequestAbortedError,
  RequestTimeoutError,
  SSR_PRIVATE_CACHE_HEADERS,
  createDataClient,
  createOptimisticMutationOptions,
  createQueryKeys,
  createSSRQueryClient,
  cursorInfiniteQueryOptions,
  dehydrateSafe,
  endpointQueryOptions,
  hydrateSafe,
  offsetInfiniteQueryOptions,
  serializeHydrationState
} from "@susanbdev/data";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");

describe("checkpoint 4 -- @susanbdev/contracts & @susanbdev/data end-to-end verification", () => {
  it("emits deterministic OpenAPI 3.0.3 and 3.1.0 documents with verified SHA-256 digests and openapi-typescript ASTs", async () => {
    assert.equal(
      sha256Hex(""),
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert.equal(
      sha256Hex("abc"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );

    const doc30A = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.0.3" });
    const doc30B = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.0.3" });
    assert.equal(computeContractDigest(doc30A), computeContractDigest(doc30B));

    const doc31 = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.1.0" });
    assert.equal(doc30A.openapi, "3.0.3");
    assert.equal(doc31.openapi, "3.1.0");

    // 3.0 uses nullable: true, 3.1 uses JSON Schema type array ["string", "null"]
    const dep30 = doc30A.components.schemas.DeploymentRecord as {
      properties: Record<string, Record<string, unknown>>;
    };
    const dep31 = doc31.components.schemas.DeploymentRecord as {
      properties: Record<string, Record<string, unknown>>;
    };
    assert.equal(dep30.properties.notes?.nullable, true);
    assert.deepEqual(dep31.properties.notes?.type, ["string", "null"]);

    const [v30, v31] = await Promise.all([
      verifyWithOpenApiTypescript(doc30A),
      verifyWithOpenApiTypescript(doc31)
    ]);
    assert.equal(v30.verified, true);
    assert.equal(v31.verified, true);
  });

  it("generates readOnly/writeOnly-aware TypeScript bindings and rejects ambiguous untyped constructs without silent any", () => {
    const doc31 = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.1.0" });
    const tsCode = generateTypeScriptBindings(doc31);
    assert.equal(/\bany\b/.test(tsCode), false, "Generated bindings must never emit any");

    // requestSchemas omits readOnly `id` and `createdAt`, includes writeOnly `deployToken`
    const reqStart = tsCode.indexOf("readonly requestSchemas:");
    const respStart = tsCode.indexOf("readonly responseSchemas:");
    const reqSlice = tsCode.slice(reqStart, respStart);
    const respSlice = tsCode.slice(respStart);

    assert.equal(reqSlice.includes("deployToken?: string"), true);
    assert.equal(reqSlice.includes("createdAt:"), false);
    // responseSchemas omits writeOnly `deployToken`, includes readOnly `createdAt`
    assert.equal(respSlice.includes("deployToken"), false);
    assert.equal(respSlice.includes("readonly createdAt: string"), true);

    // Reject external $ref
    const badExternalRef: OpenApiDocument = {
      ...doc31,
      components: {
        schemas: {
          Broken: { $ref: "https://evil.example/schema.json#/Foo" }
        }
      }
    };
    assert.throws(
      () => generateTypeScriptBindings(badExternalRef),
      UnsupportedContractFeatureError
    );

    // Reject untyped open object
    const badUntypedObj: OpenApiDocument = {
      ...doc31,
      components: {
        schemas: {
          UntypedBag: { type: "object", additionalProperties: true }
        }
      }
    };
    assert.throws(
      () => generateTypeScriptBindings(badUntypedObj),
      UnsupportedContractFeatureError
    );
  });

  it("detects breaking vs non-breaking OpenAPI changes accurately", () => {
    const baseline = emitOpenApiDocument(REFERENCE_API_CONTRACT, { version: "3.1.0" });
    const additive: OpenApiDocument = {
      ...baseline,
      paths: {
        ...baseline.paths,
        "/v1/health": {
          get: {
            operationId: "getHealth",
            summary: "Health probe",
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { ok: { type: "boolean" } },
                      required: ["ok"]
                    }
                  }
                }
              }
            }
          }
        }
      }
    };
    const additiveReport = diffOpenApiContracts(baseline, additive);
    assert.equal(additiveReport.compatible, true);
    assert.equal(additiveReport.breakingChanges.length, 0);
    assert.equal(additiveReport.nonBreakingChanges.length, 1);

    // Breaking: remove `/v1/audit-events` and add required query param to `/v1/components`
    const nextPaths = { ...baseline.paths };
    delete nextPaths["/v1/audit-events"];
    const compGet = nextPaths["/v1/components"]!.get!;
    nextPaths["/v1/components"] = {
      ...nextPaths["/v1/components"],
      get: {
        ...compGet,
        parameters: [
          ...(compGet.parameters ?? []),
          {
            name: "tenantId",
            in: "query",
            required: true,
            schema: { type: "string" }
          }
        ]
      }
    };

    const breakingReport = diffOpenApiContracts(baseline, {
      ...baseline,
      paths: nextPaths
    });
    assert.equal(breakingReport.compatible, false);
    assert.equal(
      breakingReport.breakingChanges.some((c) => c.code === "PATH_REMOVED"),
      true
    );
    assert.equal(
      breakingReport.breakingChanges.some((c) => c.code === "REQUIRED_PARAM_ADDED"),
      true
    );
  });

  it("validates untrusted payloads with readOnly/writeOnly directionality", async () => {
    const UserSchema = s.object({
      id: s.readOnly(s.string()),
      email: s.string({ format: "email" }),
      password: s.writeOnly(s.string({ minLength: 8 }))
    });
    const registry = await compileStandaloneValidatorRegistry([UserSchema]);
    const validator = createSchemaValidator({ registry });

    // Request mode: `id` is forbidden, `password` is required
    const validReq = validator.assertValid(
      UserSchema,
      { email: "ada@example.com", password: "correct-horse" },
      { direction: "request" }
    );
    assert.equal(validReq.email, "ada@example.com");

    assert.throws(
      () =>
        validator.assertValid(
          UserSchema,
          { email: "not-an-email", password: "short" },
          { direction: "request" }
        ),
      SchemaValidationError
    );

    assert.throws(
      () =>
        validator.assertValid(
          UserSchema,
          { id: "injected_id", email: "ada@example.com", password: "correct-horse" },
          { direction: "request" }
        ),
      SchemaValidationError
    );

    // Response mode: `password` is writeOnly so forbidden; `id` is required
    const validRes = validator.assertValid(
      UserSchema,
      { id: "usr_1", email: "ada@example.com" },
      { direction: "response" }
    );
    assert.equal(validRes.id, "usr_1");
  });

  it("executes live HTTP queries, cursor & offset pagination, scoped auth, retries, timeouts, aborts, malformed rejection, and optimistic rollback", async () => {
    const api = await startReferenceApiServer();
    let foreignAuthHeader: string | undefined;
    const foreignServer = http.createServer((req, res) => {
      foreignAuthHeader = req.headers.authorization;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) =>
      foreignServer.listen(0, "127.0.0.1", () => resolve())
    );
    const foreignPort = (foreignServer.address() as AddressInfo).port;

    try {
      const validator = createSchemaValidator();
      const client = createDataClient({
        baseUrl: api.baseUrl,
        validator,
        requireContractValidation: true,
        retryBaseDelayMs: 5,
        auth: {
          allowedOrigin: api.baseUrl,
          getBearerToken: () => api.validBearerToken
        }
      });

      const qc = new QueryClient({
        defaultOptions: {
          queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
          mutations: { retry: false, gcTime: Number.POSITIVE_INFINITY }
        }
      });
      const keys = createQueryKeys("deployments");

      // 1. Canonical query keys ignore property insertion order
      assert.deepEqual(
        keys.list({ b: 2, a: 1 }),
        keys.list({ a: 1, b: 2 })
      );

      // 2. Standard detail query
      const dep01 = await qc.fetchQuery(
        endpointQueryOptions(
          client,
          REFERENCE_ENDPOINTS.getDeployment,
          { path: { deploymentId: "dep_01" } },
          { queryKey: keys.detail("dep_01") }
        )
      );
      assert.equal(dep01.service, "vespoli-docs-edge");
      assert.equal(dep01.status, "active");

      // 3. Path traversal rejection before hitting wire
      await assert.rejects(
        () =>
          client.request(REFERENCE_ENDPOINTS.getDeployment, {
            path: { deploymentId: "../secret" }
          }),
        ContractValidationError
      );

      // 4. Cursor infinite query across all catalog pages
      const cursorOpts = cursorInfiniteQueryOptions(
        client,
        REFERENCE_ENDPOINTS.listCatalog,
        { query: {} },
        { pageSize: 3 }
      );
      const firstCatalog = await qc.fetchInfiniteQuery({
        ...cursorOpts,
        pages: 3
      });
      assert.equal(firstCatalog.pages.length, 3);
      const allNames = firstCatalog.pages.flatMap((p) => p.items.map((i) => i.name));
      assert.equal(allNames.length, 7);
      assert.equal(firstCatalog.pages[2]?.nextCursor, null);

      // 5. Offset infinite query across audit events (with discriminated union)
      const offsetOpts = offsetInfiniteQueryOptions(
        client,
        REFERENCE_ENDPOINTS.listAuditEvents,
        { query: {} },
        { pageSize: 2 }
      );
      const auditPages = await qc.fetchInfiniteQuery({
        ...offsetOpts,
        pages: 2
      });
      assert.equal(auditPages.pages.length, 2);
      assert.equal(
        auditPages.pages.flatMap((p) => p.items).length,
        4
      );

      // 6. Scoped Bearer auth: attaches to api.baseUrl, NEVER leaks to foreign origin
      const created = await client.request(REFERENCE_ENDPOINTS.createDeployment, {
        body: {
          service: "vespoli-worker",
          environment: "staging",
          status: "active",
          notes: "Canary rollout",
          deployToken: "secret-deploy-token-123"
        }
      });
      assert.equal(created.service, "vespoli-worker");
      assert.equal("deployToken" in created, false);

      await client.request(
        {
          method: "GET",
          path: `http://127.0.0.1:${foreignPort}/probe`
        },
        undefined
      );
      assert.equal(
        foreignAuthHeader,
        undefined,
        "Bearer credentials must never be sent to a foreign origin"
      );

      // Unauthenticated client receives normalized HttpStatusError(401)
      const anonClient = createDataClient({ baseUrl: api.baseUrl, validator });
      await assert.rejects(
        () =>
          anonClient.request(REFERENCE_ENDPOINTS.createDeployment, {
            body: {
              service: "unauth-service",
              environment: "staging",
              status: "active",
              notes: null
            }
          }),
        (err: unknown) => err instanceof HttpStatusError && err.status === 401
      );

      // 7. Malformed response rejected at untrusted boundary before cache insertion
      const corruptKey = ["catalog", "corrupt"] as const;
      await assert.rejects(
        () =>
          qc.fetchQuery(
            endpointQueryOptions(
              client,
              REFERENCE_ENDPOINTS.listCatalog,
              { query: {} },
              {
                queryKey: corruptKey,
                requestOptions: { headers: { "x-vui-fault": "malformed-response" } }
              }
            )
          ),
        ContractValidationError
      );
      assert.equal(
        qc.getQueryData(corruptKey),
        undefined,
        "Corrupted responses must never enter QueryClient cache"
      );

      // 8. Timeout vs Caller Abort distinction
      await assert.rejects(
        () =>
          client.request(
            REFERENCE_ENDPOINTS.listCatalog,
            { query: {} },
            {
              timeoutMs: 25,
              maxRetries: 0,
              headers: { "x-vui-fault": "slow-ms:160" }
            }
          ),
        RequestTimeoutError
      );

      const abortCtrl = new AbortController();
      const abortPromise = client.request(
        REFERENCE_ENDPOINTS.listCatalog,
        { query: {} },
        {
          signal: abortCtrl.signal,
          timeoutMs: 5_000,
          headers: { "x-vui-fault": "slow-ms:200" }
        }
      );
      setTimeout(() => abortCtrl.abort(), 15);
      await assert.rejects(() => abortPromise, RequestAbortedError);

      // 9. Safe retry policy: GET retries transient 503s; POST does NOT retry without idempotencyKey
      const retriedPage = await client.request(
        REFERENCE_ENDPOINTS.listCatalog,
        { query: { limit: 2 } },
        {
          maxRetries: 2,
          headers: { "x-vui-fault": "flaky-503:2:get-catalog-retry" }
        }
      );
      assert.equal(retriedPage.items.length, 2);

      const postCountBefore = api.getRequestCount("POST /v1/deployments");
      await assert.rejects(
        () =>
          client.request(
            REFERENCE_ENDPOINTS.createDeployment,
            {
              body: {
                service: "non-retried-post",
                environment: "staging",
                status: "active",
                notes: null
              }
            },
            {
              headers: { "x-vui-fault": "flaky-503:1:post-no-retry" }
            }
          ),
        (err: unknown) => err instanceof HttpStatusError && err.status === 503
      );
      assert.equal(
        api.getRequestCount("POST /v1/deployments") - postCountBefore,
        1,
        "Non-idempotent POST must not auto-retry on 503"
      );

      // 10. Optimistic update + deterministic rollback on 409 conflict
      const depKey = keys.detail("dep_01");
      assert.equal(qc.getQueryData<typeof dep01>(depKey)?.status, "active");

      let sawOptimisticPaused = false;
      const optMutation = new MutationObserver(
        qc,
        createOptimisticMutationOptions({
          client,
          endpoint: REFERENCE_ENDPOINTS.updateDeployment,
          queryClient: qc,
          targetKey: depKey,
          requestOptions: {
            headers: { "x-vui-fault": "force-conflict" }
          },
          applyOptimistic: (prev, vars) => {
            const next = {
              ...(prev ?? dep01),
              status: vars.body.status
            };
            sawOptimisticPaused = next.status === "paused";
            return next;
          }
        })
      );

      await assert.rejects(
        () =>
          optMutation.mutate({
            path: { deploymentId: "dep_01" },
            body: { status: "paused" }
          }),
        (err: unknown) => err instanceof HttpStatusError && err.status === 409
      );
      assert.equal(sawOptimisticPaused, true, "Optimistic state applied immediately");
      assert.equal(
        qc.getQueryData<typeof dep01>(depKey)?.status,
        "active",
        "Cache rolled back cleanly after 409 conflict"
      );
    } finally {
      await api.close();
      await new Promise<void>((resolve) => foreignServer.close(() => resolve()));
    }
  });

  it("isolates SSR QueryClients per request and escapes XSS vectors in serialized hydration payloads", () => {
    const ssrA = createSSRQueryClient();
    const ssrB = createSSRQueryClient();
    assert.notEqual(ssrA, ssrB);

    ssrA.setQueryData(["viewer"], {
      name: "Alice </script><script>evil()</script> & Bob"
    });
    assert.equal(ssrB.getQueryData(["viewer"]), undefined);
    assert.equal(SSR_PRIVATE_CACHE_HEADERS["Cache-Control"], "private, no-store, max-age=0");

    const dehydrated = dehydrateSafe(ssrA);
    const serialized = serializeHydrationState(dehydrated);
    assert.equal(serialized.includes("</script>"), false);
    assert.equal(serialized.includes("<script>"), false);
    assert.equal(serialized.includes("\\u003c/script\\u003e"), true);

    const clientTarget = createSSRQueryClient();
    hydrateSafe(clientTarget, serialized);
    assert.deepEqual(clientTarget.getQueryData(["viewer"]), {
      name: "Alice </script><script>evil()</script> & Bob"
    });
  });

  it("enforces zero optional-package bundle leakage into @susanbdev/ui and zero build-time codegen leakage into browser bundles", async () => {
    // 1. Core @susanbdev/ui Button bundle contains 0 bytes from @susanbdev/data or @susanbdev/contracts
    const uiBundle = await esbuild.build({
      stdin: {
        contents: `import { Button } from "@susanbdev/ui"; console.log(Button);`,
        resolveDir: REPO_ROOT,
        loader: "ts"
      },
      bundle: true,
      write: false,
      format: "esm",
      external: ["react", "react/jsx-runtime"]
    });
    const uiCode = uiBundle.outputFiles[0]!.text;
    assert.equal(uiCode.includes("createDataClient"), false);
    assert.equal(uiCode.includes("Ajv"), false);

    // 2. Browser bundle of @susanbdev/contracts + @susanbdev/data succeeds with 0 build-time codegen, 0 eval/Function, and 0 node:http imports
    const dataBundle = await esbuild.build({
      stdin: {
        contents: `
          import { s, defineRoute, toEndpointContract, createSchemaValidator } from "@susanbdev/contracts";
          import REFERENCE_VALIDATORS from "@susanbdev/contracts/reference-validators";
          import { createDataClient, endpointQueryOptions } from "@susanbdev/data";
          const route = defineRoute({
            operationId: "ping",
            method: "GET",
            path: "/ping",
            summary: "Ping",
            responses: { 200: { description: "OK", schema: s.object({ ok: s.boolean() }) } }
          });
          const client = createDataClient({
            baseUrl: "https://api.example.com",
            validator: createSchemaValidator({ registry: REFERENCE_VALIDATORS })
          });
          console.log(endpointQueryOptions(client, toEndpointContract(route), {}));
        `,
        resolveDir: REPO_ROOT,
        loader: "ts"
      },
      bundle: true,
      platform: "browser",
      write: false,
      format: "esm",
      external: ["react", "@tanstack/react-query"]
    });
    const browserCode = dataBundle.outputFiles[0]!.text;
    assert.equal(browserCode.includes("openapi-typescript"), false);
    assert.equal(browserCode.includes("node:http"), false);
    assert.equal(/\beval\s*\(/.test(browserCode), false);
    assert.equal(/\bFunction\b/.test(browserCode), false);
  });
});

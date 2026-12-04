import http from "node:http";
import type { AddressInfo } from "node:net";
import { compileStandaloneValidatorRegistry } from "./codegen.ts";
import {
  computeContractDigest,
  type ApiContractSpec,
  type OpenApiDocument,
  type OpenApiOperationObject
} from "./openapi.ts";
import {
  defineController,
  defineRoute,
  s,
  toEndpointContract
} from "./schema.ts";
import {
  createSchemaValidator,
  registerPrecompiledValidators
} from "./validator.ts";

export interface ContractChangeItem {
  readonly severity: "breaking" | "non-breaking";
  readonly code:
    | "PATH_REMOVED"
    | "PATH_ADDED"
    | "OPERATION_REMOVED"
    | "OPERATION_ADDED"
    | "REQUIRED_PARAM_ADDED"
    | "OPTIONAL_PARAM_ADDED"
    | "PARAM_REMOVED"
    | "REQUIRED_REQUEST_BODY_ADDED"
    | "REQUIRED_REQUEST_PROP_ADDED"
    | "REQUEST_PROP_ENUM_NARROWED"
    | "SUCCESS_STATUS_REMOVED"
    | "REQUIRED_RESPONSE_PROP_REMOVED"
    | "RESPONSE_PROP_TYPE_CHANGED"
    | "RESPONSE_PROP_MADE_NULLABLE"
    | "OPTIONAL_RESPONSE_PROP_ADDED";
  readonly location: string;
  readonly message: string;
}

export interface ContractCompatibilityReport {
  readonly compatible: boolean;
  readonly baselineDigest: string;
  readonly candidateDigest: string;
  readonly identical: boolean;
  readonly breakingChanges: readonly ContractChangeItem[];
  readonly nonBreakingChanges: readonly ContractChangeItem[];
}

function resolveSchemaRef(
  doc: OpenApiDocument,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!schema) return undefined;
  if (typeof schema.$ref === "string" && schema.$ref.startsWith("#/components/schemas/")) {
    const name = schema.$ref.slice("#/components/schemas/".length);
    return doc.components.schemas[name];
  }
  if (Array.isArray(schema.allOf) && schema.allOf.length === 1) {
    const resolved = resolveSchemaRef(doc, schema.allOf[0] as Record<string, unknown>);
    if (resolved && schema.nullable === true) {
      return { ...resolved, nullable: true };
    }
    return resolved;
  }
  return schema;
}

function isSchemaNullable(schema: Record<string, unknown>): boolean {
  if (schema.nullable === true) return true;
  if (Array.isArray(schema.type) && schema.type.includes("null")) return true;
  if (
    Array.isArray(schema.oneOf) &&
    schema.oneOf.some((item) => (item as Record<string, unknown>).type === "null")
  ) {
    return true;
  }
  return false;
}

function primarySchemaType(schema: Record<string, unknown>): string {
  if (typeof schema.type === "string") return schema.type;
  if (Array.isArray(schema.type)) {
    const nonNull = schema.type.filter((t) => t !== "null");
    return nonNull.join("|");
  }
  if (Array.isArray(schema.oneOf)) return "oneOf";
  return "unknown";
}

function compareOperation(
  baseDoc: OpenApiDocument,
  candDoc: OpenApiDocument,
  baseOp: OpenApiOperationObject,
  candOp: OpenApiOperationObject,
  loc: string,
  changes: ContractChangeItem[]
): void {
  const baseParams = new Map((baseOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]));
  const candParams = new Map((candOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]));

  for (const [key, candParam] of candParams) {
    const prev = baseParams.get(key);
    if (!prev) {
      if (candParam.required) {
        changes.push({
          severity: "breaking",
          code: "REQUIRED_PARAM_ADDED",
          location: `${loc}/parameters/${key}`,
          message: `Added required ${candParam.in} parameter "${candParam.name}"`
        });
      } else {
        changes.push({
          severity: "non-breaking",
          code: "OPTIONAL_PARAM_ADDED",
          location: `${loc}/parameters/${key}`,
          message: `Added optional ${candParam.in} parameter "${candParam.name}"`
        });
      }
    } else if (!prev.required && candParam.required) {
      changes.push({
        severity: "breaking",
        code: "REQUIRED_PARAM_ADDED",
        location: `${loc}/parameters/${key}`,
        message: `Parameter "${candParam.name}" changed from optional to required`
      });
    }
  }

  for (const [key, prevParam] of baseParams) {
    if (!candParams.has(key)) {
      changes.push({
        severity: "breaking",
        code: "PARAM_REMOVED",
        location: `${loc}/parameters/${key}`,
        message: `Removed parameter "${prevParam.name}"`
      });
    }
  }

  if (!baseOp.requestBody && candOp.requestBody?.required) {
    changes.push({
      severity: "breaking",
      code: "REQUIRED_REQUEST_BODY_ADDED",
      location: `${loc}/requestBody`,
      message: "Added required request body to operation that previously accepted none"
    });
  } else if (baseOp.requestBody && candOp.requestBody) {
    const baseReqSchema = resolveSchemaRef(
      baseDoc,
      baseOp.requestBody.content["application/json"]?.schema
    );
    const candReqSchema = resolveSchemaRef(
      candDoc,
      candOp.requestBody.content["application/json"]?.schema
    );
    if (baseReqSchema && candReqSchema) {
      const baseReqSet = new Set<string>(
        Array.isArray(baseReqSchema.required) ? (baseReqSchema.required as string[]) : []
      );
      const candReqSet = new Set<string>(
        Array.isArray(candReqSchema.required) ? (candReqSchema.required as string[]) : []
      );
      const baseProps = (baseReqSchema.properties ?? {}) as Record<string, Record<string, unknown>>;
      const candProps = (candReqSchema.properties ?? {}) as Record<string, Record<string, unknown>>;

      for (const reqProp of candReqSet) {
        if (!baseReqSet.has(reqProp)) {
          changes.push({
            severity: "breaking",
            code: "REQUIRED_REQUEST_PROP_ADDED",
            location: `${loc}/requestBody/properties/${reqProp}`,
            message: `Added required request property "${reqProp}"`
          });
        }
      }
      for (const [propName, baseProp] of Object.entries(baseProps)) {
        const candProp = candProps[propName];
        if (!candProp) continue;
        if (Array.isArray(baseProp.enum) && Array.isArray(candProp.enum)) {
          const candEnum = new Set(candProp.enum);
          for (const val of baseProp.enum) {
            if (val !== null && !candEnum.has(val)) {
              changes.push({
                severity: "breaking",
                code: "REQUEST_PROP_ENUM_NARROWED",
                location: `${loc}/requestBody/properties/${propName}`,
                message: `Removed allowed request enum value "${String(val)}" on "${propName}"`
              });
            }
          }
        }
      }
    }
  }

  for (const [status, baseResp] of Object.entries(baseOp.responses)) {
    const isSuccess = status.startsWith("2");
    const candResp = candOp.responses[status];
    if (!candResp) {
      if (isSuccess) {
        changes.push({
          severity: "breaking",
          code: "SUCCESS_STATUS_REMOVED",
          location: `${loc}/responses/${status}`,
          message: `Removed success status response ${status}`
        });
      }
      continue;
    }

    const baseSchema = resolveSchemaRef(
      baseDoc,
      baseResp.content?.["application/json"]?.schema
    );
    const candSchema = resolveSchemaRef(
      candDoc,
      candResp.content?.["application/json"]?.schema
    );
    if (!baseSchema || !candSchema) continue;

    const baseProps = (baseSchema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const candProps = (candSchema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const baseReq = new Set<string>(
      Array.isArray(baseSchema.required) ? (baseSchema.required as string[]) : []
    );
    const candReq = new Set<string>(
      Array.isArray(candSchema.required) ? (candSchema.required as string[]) : []
    );

    for (const [propName, basePropRaw] of Object.entries(baseProps)) {
      const candPropRaw = candProps[propName];
      if (!candPropRaw || (baseReq.has(propName) && !candReq.has(propName))) {
        changes.push({
          severity: "breaking",
          code: "REQUIRED_RESPONSE_PROP_REMOVED",
          location: `${loc}/responses/${status}/properties/${propName}`,
          message: `Response property "${propName}" was removed or made optional`
        });
        continue;
      }
      const baseProp = resolveSchemaRef(baseDoc, basePropRaw) ?? basePropRaw;
      const candProp = resolveSchemaRef(candDoc, candPropRaw) ?? candPropRaw;
      if (primarySchemaType(baseProp) !== primarySchemaType(candProp)) {
        changes.push({
          severity: "breaking",
          code: "RESPONSE_PROP_TYPE_CHANGED",
          location: `${loc}/responses/${status}/properties/${propName}`,
          message: `Response property "${propName}" changed type from ${primarySchemaType(baseProp)} to ${primarySchemaType(candProp)}`
        });
      }
      if (!isSchemaNullable(basePropRaw) && isSchemaNullable(candPropRaw)) {
        changes.push({
          severity: "breaking",
          code: "RESPONSE_PROP_MADE_NULLABLE",
          location: `${loc}/responses/${status}/properties/${propName}`,
          message: `Response property "${propName}" became nullable`
        });
      }
    }

    for (const propName of Object.keys(candProps)) {
      if (!(propName in baseProps)) {
        changes.push({
          severity: "non-breaking",
          code: "OPTIONAL_RESPONSE_PROP_ADDED",
          location: `${loc}/responses/${status}/properties/${propName}`,
          message: `Added response property "${propName}"`
        });
      }
    }
  }
}

export function diffOpenApiContracts(
  baseline: OpenApiDocument,
  candidate: OpenApiDocument
): ContractCompatibilityReport {
  const baselineDigest = computeContractDigest(baseline);
  const candidateDigest = computeContractDigest(candidate);
  const changes: ContractChangeItem[] = [];

  for (const [pathKey, baseItem] of Object.entries(baseline.paths)) {
    const candItem = candidate.paths[pathKey];
    if (!candItem) {
      changes.push({
        severity: "breaking",
        code: "PATH_REMOVED",
        location: `#/paths/${pathKey}`,
        message: `Removed path "${pathKey}"`
      });
      continue;
    }
    for (const [method, baseOp] of Object.entries(baseItem)) {
      if (!baseOp) continue;
      const candOp = candItem[method as keyof typeof candItem];
      if (!candOp) {
        changes.push({
          severity: "breaking",
          code: "OPERATION_REMOVED",
          location: `#/paths/${pathKey}/${method}`,
          message: `Removed ${method.toUpperCase()} operation on "${pathKey}"`
        });
        continue;
      }
      compareOperation(
        baseline,
        candidate,
        baseOp,
        candOp,
        `#/paths/${pathKey}/${method}`,
        changes
      );
    }
    for (const [method, candOp] of Object.entries(candItem)) {
      if (candOp && !baseItem[method as keyof typeof baseItem]) {
        changes.push({
          severity: "non-breaking",
          code: "OPERATION_ADDED",
          location: `#/paths/${pathKey}/${method}`,
          message: `Added ${method.toUpperCase()} operation on "${pathKey}"`
        });
      }
    }
  }

  for (const pathKey of Object.keys(candidate.paths)) {
    if (!(pathKey in baseline.paths)) {
      changes.push({
        severity: "non-breaking",
        code: "PATH_ADDED",
        location: `#/paths/${pathKey}`,
        message: `Added path "${pathKey}"`
      });
    }
  }

  const breakingChanges = changes.filter((c) => c.severity === "breaking");
  const nonBreakingChanges = changes.filter((c) => c.severity === "non-breaking");

  return {
    compatible: breakingChanges.length === 0,
    baselineDigest,
    candidateDigest,
    identical: baselineDigest === candidateDigest,
    breakingChanges,
    nonBreakingChanges
  };
}

// ============================================================================
// Canonical Reference API Contract & Local Loopback Conformance Fixture
// ============================================================================

export const ProblemDetailsSchema = s.object(
  {
    code: s.enum([
      "BAD_REQUEST",
      "UNAUTHORIZED",
      "NOT_FOUND",
      "CONFLICT",
      "INTERNAL_ERROR"
    ]),
    message: s.string({ minLength: 1 }),
    requestId: s.readOnly(s.string())
  },
  { refName: "ProblemDetails" }
);

export const CatalogComponentSchema = s.object(
  {
    name: s.string({ minLength: 1 }),
    tag: s.string({ minLength: 1 }),
    category: s.enum(["layout", "forms", "selection", "data", "overlay", "status", "typography"]),
    cssSelector: s.string({ minLength: 1 }),
    gzipBytes: s.integer({ minimum: 0 }),
    deprecatedNote: s.nullable(s.string())
  },
  { refName: "CatalogComponent" }
);

export const CursorCatalogPageSchema = s.object(
  {
    items: s.array(CatalogComponentSchema),
    nextCursor: s.nullable(s.string()),
    total: s.integer({ minimum: 0 })
  },
  { refName: "CursorCatalogPage" }
);

export const AuditTargetSchema = s.union(
  [
    s.object({
      kind: s.literal("deployment"),
      deploymentId: s.string()
    }),
    s.object({
      kind: s.literal("token-theme"),
      themeName: s.enum(["verdant", "editorial", "expressive", "dense"])
    })
  ],
  { discriminator: "kind" }
);

export const AuditEventSchema = s.object(
  {
    id: s.readOnly(s.string()),
    timestamp: s.readOnly(s.string({ format: "date-time" })),
    severity: s.enum(["info", "warn", "critical"]),
    actor: s.string(),
    summary: s.string(),
    target: AuditTargetSchema
  },
  { refName: "AuditEvent" }
);

export const OffsetAuditPageSchema = s.object(
  {
    items: s.array(AuditEventSchema),
    offset: s.integer({ minimum: 0 }),
    limit: s.integer({ minimum: 1 }),
    total: s.integer({ minimum: 0 })
  },
  { refName: "OffsetAuditPage" }
);

export const DeploymentRecordSchema = s.object(
  {
    id: s.readOnly(s.string()),
    service: s.string({ minLength: 2, maxLength: 64 }),
    environment: s.enum(["staging", "production"]),
    status: s.enum(["active", "paused", "archived"]),
    createdAt: s.readOnly(s.string({ format: "date-time" })),
    notes: s.nullable(s.string()),
    deployToken: s.optional(s.writeOnly(s.string({ minLength: 8 })))
  },
  { refName: "DeploymentRecord" }
);

export const DeploymentPatchSchema = s.object(
  {
    status: s.enum(["active", "paused", "archived"]),
    notes: s.optional(s.nullable(s.string()))
  },
  { refName: "DeploymentPatch" }
);

export const listCatalogRoute = defineRoute({
  operationId: "listCatalogComponents",
  method: "GET",
  path: "/components",
  summary: "List VUI catalog components using cursor pagination.",
  pagination: { style: "cursor" },
  params: {
    query: s.object({
      cursor: s.optional(s.string()),
      limit: s.optional(s.integer({ minimum: 1, maximum: 50 })),
      category: s.optional(
        s.enum(["layout", "forms", "selection", "data", "overlay", "status", "typography"])
      )
    })
  },
  responses: {
    200: {
      description: "Cursor-paginated component catalog page.",
      schema: CursorCatalogPageSchema
    },
    400: {
      description: "Invalid pagination query parameters.",
      schema: ProblemDetailsSchema
    },
    500: {
      description: "Transient upstream fault.",
      schema: ProblemDetailsSchema
    }
  }
});

export const listAuditEventsRoute = defineRoute({
  operationId: "listAuditEvents",
  method: "GET",
  path: "/audit-events",
  summary: "List control-plane audit events using offset pagination.",
  pagination: { style: "offset" },
  params: {
    query: s.object({
      offset: s.optional(s.integer({ minimum: 0 })),
      limit: s.optional(s.integer({ minimum: 1, maximum: 50 })),
      severity: s.optional(s.enum(["info", "warn", "critical"]))
    })
  },
  responses: {
    200: {
      description: "Offset-paginated audit event page.",
      schema: OffsetAuditPageSchema
    },
    400: {
      description: "Invalid offset query parameters.",
      schema: ProblemDetailsSchema
    }
  }
});

export const getDeploymentRoute = defineRoute({
  operationId: "getDeployment",
  method: "GET",
  path: "/deployments/{deploymentId}",
  summary: "Fetch a single deployment record by identifier.",
  params: {
    path: s.object({
      deploymentId: s.string({ minLength: 1 })
    })
  },
  responses: {
    200: {
      description: "Deployment record found.",
      schema: DeploymentRecordSchema
    },
    404: {
      description: "Deployment record not found.",
      schema: ProblemDetailsSchema
    }
  }
});

export const createDeploymentRoute = defineRoute({
  operationId: "createDeployment",
  method: "POST",
  path: "/deployments",
  summary: "Create a new deployment record (requires scoped Bearer token).",
  auth: "bearer",
  requestBody: {
    required: true,
    description: "New deployment payload with writeOnly deployToken.",
    schema: DeploymentRecordSchema
  },
  responses: {
    201: {
      description: "Deployment created.",
      schema: DeploymentRecordSchema
    },
    400: {
      description: "Invalid deployment payload.",
      schema: ProblemDetailsSchema
    },
    401: {
      description: "Missing or invalid Bearer token.",
      schema: ProblemDetailsSchema
    },
    409: {
      description: "Deployment conflict.",
      schema: ProblemDetailsSchema
    }
  }
});

export const updateDeploymentRoute = defineRoute({
  operationId: "updateDeployment",
  method: "PATCH",
  path: "/deployments/{deploymentId}",
  summary: "Update deployment status or operator notes.",
  auth: "bearer",
  params: {
    path: s.object({
      deploymentId: s.string({ minLength: 1 })
    })
  },
  requestBody: {
    required: true,
    schema: DeploymentPatchSchema
  },
  responses: {
    200: {
      description: "Updated deployment record.",
      schema: DeploymentRecordSchema
    },
    400: {
      description: "Invalid patch body.",
      schema: ProblemDetailsSchema
    },
    401: {
      description: "Unauthorized.",
      schema: ProblemDetailsSchema
    },
    404: {
      description: "Deployment not found.",
      schema: ProblemDetailsSchema
    },
    409: {
      description: "Optimistic update conflict.",
      schema: ProblemDetailsSchema
    }
  }
});

export const CatalogController = defineController({
  name: "CatalogController",
  basePath: "/v1",
  tag: "catalog",
  routes: [listCatalogRoute]
});

export const AuditController = defineController({
  name: "AuditController",
  basePath: "/v1",
  tag: "audit",
  routes: [listAuditEventsRoute]
});

export const DeploymentsController = defineController({
  name: "DeploymentsController",
  basePath: "/v1",
  tag: "deployments",
  routes: [getDeploymentRoute, createDeploymentRoute, updateDeploymentRoute]
});

export const REFERENCE_API_CONTRACT: ApiContractSpec = {
  info: {
    title: "VUI Control Plane Reference API",
    version: "1.0.0",
    description:
      "Deterministic local reference contract verifying OpenAPI 3.0/3.1 generation, TypeScript bindings, runtime validation, pagination, auth scoping, and optimistic mutations."
  },
  servers: [
    {
      url: "http://127.0.0.1:0",
      description: "Local loopback conformance server"
    }
  ],
  controllers: [CatalogController, AuditController, DeploymentsController]
};

export const REFERENCE_ENDPOINTS = {
  listCatalog: toEndpointContract(CatalogController.routes[0]),
  listAuditEvents: toEndpointContract(AuditController.routes[0]),
  getDeployment: toEndpointContract(DeploymentsController.routes[0]),
  createDeployment: toEndpointContract(DeploymentsController.routes[1]),
  updateDeployment: toEndpointContract(DeploymentsController.routes[2])
} as const;

export interface ReferenceServerHandle {
  readonly baseUrl: string;
  readonly port: number;
  readonly validBearerToken: string;
  readonly getRequestCount: (key?: string) => number;
  readonly close: () => Promise<void>;
}

export async function startReferenceApiServer(options?: {
  readonly validBearerToken?: string;
}): Promise<ReferenceServerHandle> {
  const validBearerToken = options?.validBearerToken ?? "vui-local-test-token";
  const registry = await compileStandaloneValidatorRegistry([
    REFERENCE_API_CONTRACT
  ]);
  registerPrecompiledValidators(registry);
  const validator = createSchemaValidator({ registry });
  const requestCounts = new Map<string, number>();
  const flakyCounters = new Map<string, number>();

  const catalogSeed = [
    { name: "Button", tag: "button", category: "forms" as const, cssSelector: ".vui-button", gzipBytes: 443, deprecatedNote: null },
    { name: "Form", tag: "form", category: "forms" as const, cssSelector: ".vui-form", gzipBytes: 312, deprecatedNote: null },
    { name: "Combobox", tag: "input", category: "selection" as const, cssSelector: ".vui-combobox", gzipBytes: 488, deprecatedNote: null },
    { name: "Container", tag: "div", category: "layout" as const, cssSelector: ".vui-container", gzipBytes: 295, deprecatedNote: null },
    { name: "Dialog", tag: "dialog", category: "overlay" as const, cssSelector: ".vui-dialog", gzipBytes: 510, deprecatedNote: null },
    { name: "Table", tag: "table", category: "data" as const, cssSelector: ".vui-table", gzipBytes: 402, deprecatedNote: null },
    { name: "Alert", tag: "div", category: "status" as const, cssSelector: ".vui-alert", gzipBytes: 376, deprecatedNote: null }
  ];

  const auditSeed = [
    {
      id: "evt_01",
      timestamp: "2026-12-03T12:00:00Z",
      severity: "info" as const,
      actor: "ci-bot",
      summary: "Verified Verdant token schema contrast ratios",
      target: { kind: "token-theme" as const, themeName: "verdant" as const }
    },
    {
      id: "evt_02",
      timestamp: "2026-12-03T12:05:00Z",
      severity: "warn" as const,
      actor: "release-gate",
      summary: "Deployment dep_01 paused for canary inspection",
      target: { kind: "deployment" as const, deploymentId: "dep_01" }
    },
    {
      id: "evt_03",
      timestamp: "2026-12-03T12:10:00Z",
      severity: "critical" as const,
      actor: "policy-engine",
      summary: "Rejected unverified schema drift on staging",
      target: { kind: "deployment" as const, deploymentId: "dep_02" }
    },
    {
      id: "evt_04",
      timestamp: "2026-12-03T12:15:00Z",
      severity: "info" as const,
      actor: "styleguide",
      summary: "Published editorial typography preset",
      target: { kind: "token-theme" as const, themeName: "editorial" as const }
    }
  ];

  const deployments = new Map<
    string,
    {
      id: string;
      service: string;
      environment: "staging" | "production";
      status: "active" | "paused" | "archived";
      createdAt: string;
      notes: string | null;
    }
  >([
    [
      "dep_01",
      {
        id: "dep_01",
        service: "vespoli-docs-edge",
        environment: "production",
        status: "active",
        createdAt: "2026-12-03T10:00:00Z",
        notes: "Primary SSR edge worker"
      }
    ],
    [
      "dep_02",
      {
        id: "dep_02",
        service: "vespoli-control-api",
        environment: "staging",
        status: "paused",
        createdAt: "2026-12-03T11:00:00Z",
        notes: null
      }
    ]
  ]);
  let seq = 3;

  const sendJson = (res: http.ServerResponse, status: number, payload: unknown): void => {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    });
    res.end(body);
  };

  const readJsonBody = (req: http.IncomingMessage): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        if (!raw.trim()) {
          resolve(undefined);
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          reject(err);
        }
      });
      req.on("error", reject);
    });

  const checkBearer = (req: http.IncomingMessage): boolean => {
    const header = req.headers.authorization;
    return header === `Bearer ${validBearerToken}`;
  };

  const server = http.createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const routeKey = `${method} ${url.pathname}`;
    requestCounts.set(routeKey, (requestCounts.get(routeKey) ?? 0) + 1);
    requestCounts.set("*", (requestCounts.get("*") ?? 0) + 1);

    const faultHeader = String(req.headers["x-vui-fault"] ?? "");
    if (faultHeader.startsWith("slow-ms:")) {
      const delayMs = Number(faultHeader.slice("slow-ms:".length)) || 50;
      await new Promise((r) => setTimeout(r, delayMs));
    }
    if (faultHeader.startsWith("flaky-503:")) {
      const parts = faultHeader.split(":");
      const failTimes = Number(parts[1]) || 1;
      const token = parts[2] ?? routeKey;
      const seen = flakyCounters.get(token) ?? 0;
      flakyCounters.set(token, seen + 1);
      if (seen < failTimes) {
        sendJson(res, 503, {
          code: "INTERNAL_ERROR",
          message: `Simulated transient 503 #${seen + 1}`,
          requestId: `req_${seen + 1}`
        });
        return;
      }
    }
    if (faultHeader === "malformed-response") {
      sendJson(res, 200, {
        corrupted: true,
        items: "not-an-array"
      });
      return;
    }

    if (method === "GET" && url.pathname === "/v1/components") {
      const limitRaw = url.searchParams.get("limit");
      const limit = limitRaw ? Number(limitRaw) : 3;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
        sendJson(res, 400, {
          code: "BAD_REQUEST",
          message: "limit must be an integer between 1 and 50",
          requestId: "req_bad_limit"
        });
        return;
      }
      const category = url.searchParams.get("category");
      const filtered = category
        ? catalogSeed.filter((item) => item.category === category)
        : catalogSeed;
      const cursor = url.searchParams.get("cursor");
      const startIndex = cursor
        ? Math.max(
            0,
            filtered.findIndex((item) => item.name === cursor) + 1
          )
        : 0;
      const slice = filtered.slice(startIndex, startIndex + limit);
      const nextCursor =
        startIndex + limit < filtered.length && slice.length > 0
          ? slice[slice.length - 1]!.name
          : null;
      const payload = validator.assertValid(
        CursorCatalogPageSchema,
        {
          items: slice,
          nextCursor,
          total: filtered.length
        },
        { direction: "response", targetPath: "/v1/components" }
      );
      sendJson(res, 200, payload);
      return;
    }

    if (method === "GET" && url.pathname === "/v1/audit-events") {
      const offset = url.searchParams.get("offset")
        ? Number(url.searchParams.get("offset"))
        : 0;
      const limit = url.searchParams.get("limit")
        ? Number(url.searchParams.get("limit"))
        : 2;
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1) {
        sendJson(res, 400, {
          code: "BAD_REQUEST",
          message: "Invalid offset or limit",
          requestId: "req_bad_offset"
        });
        return;
      }
      const severity = url.searchParams.get("severity");
      const filtered = severity
        ? auditSeed.filter((e) => e.severity === severity)
        : auditSeed;
      const items = filtered.slice(offset, offset + limit);
      const payload = validator.assertValid(
        OffsetAuditPageSchema,
        {
          items,
          offset,
          limit,
          total: filtered.length
        },
        { direction: "response", targetPath: "/v1/audit-events" }
      );
      sendJson(res, 200, payload);
      return;
    }

    const depMatch = /^\/v1\/deployments\/([^/]+)$/.exec(url.pathname);
    if (method === "GET" && depMatch) {
      const id = decodeURIComponent(depMatch[1]!);
      const record = deployments.get(id);
      if (!record) {
        sendJson(res, 404, {
          code: "NOT_FOUND",
          message: `Deployment "${id}" does not exist`,
          requestId: "req_404"
        });
        return;
      }
      sendJson(res, 200, record);
      return;
    }

    if (method === "POST" && url.pathname === "/v1/deployments") {
      if (!checkBearer(req)) {
        sendJson(res, 401, {
          code: "UNAUTHORIZED",
          message: "Missing or invalid Bearer token",
          requestId: "req_401"
        });
        return;
      }
      if (faultHeader === "force-conflict") {
        sendJson(res, 409, {
          code: "CONFLICT",
          message: "Simulated deployment lock conflict",
          requestId: "req_409"
        });
        return;
      }
      let rawBody: unknown;
      try {
        rawBody = await readJsonBody(req);
      } catch {
        sendJson(res, 400, {
          code: "BAD_REQUEST",
          message: "Invalid JSON body",
          requestId: "req_json"
        });
        return;
      }
      const validated = validator.validate(DeploymentRecordSchema, rawBody, {
        direction: "request"
      });
      if (!validated.ok) {
        sendJson(res, 400, {
          code: "BAD_REQUEST",
          message: validated.issues.map((i) => `${i.instancePath} ${i.message}`).join("; "),
          requestId: "req_schema"
        });
        return;
      }
      const id = `dep_0${seq++}`;
      const created = {
        id,
        service: validated.value.service,
        environment: validated.value.environment,
        status: validated.value.status,
        createdAt: "2026-12-03T12:30:00Z",
        notes: validated.value.notes
      };
      // Notice deployToken is writeOnly and intentionally never stored or echoed!
      deployments.set(id, created);
      const safeOut = validator.assertValid(DeploymentRecordSchema, created, {
        direction: "response"
      });
      sendJson(res, 201, safeOut);
      return;
    }

    if (method === "PATCH" && depMatch) {
      if (!checkBearer(req)) {
        sendJson(res, 401, {
          code: "UNAUTHORIZED",
          message: "Missing or invalid Bearer token",
          requestId: "req_401"
        });
        return;
      }
      if (faultHeader === "force-conflict") {
        sendJson(res, 409, {
          code: "CONFLICT",
          message: "Simulated optimistic concurrency conflict",
          requestId: "req_patch_409"
        });
        return;
      }
      const id = decodeURIComponent(depMatch[1]!);
      const existing = deployments.get(id);
      if (!existing) {
        sendJson(res, 404, {
          code: "NOT_FOUND",
          message: `Deployment "${id}" not found`,
          requestId: "req_patch_404"
        });
        return;
      }
      let rawBody: unknown;
      try {
        rawBody = await readJsonBody(req);
      } catch {
        sendJson(res, 400, {
          code: "BAD_REQUEST",
          message: "Invalid JSON body",
          requestId: "req_patch_json"
        });
        return;
      }
      const validated = validator.validate(DeploymentPatchSchema, rawBody, {
        direction: "request"
      });
      if (!validated.ok) {
        sendJson(res, 400, {
          code: "BAD_REQUEST",
          message: validated.issues.map((i) => i.message).join("; "),
          requestId: "req_patch_schema"
        });
        return;
      }
      const updated = {
        ...existing,
        status: validated.value.status,
        notes:
          validated.value.notes !== undefined ? validated.value.notes : existing.notes
      };
      deployments.set(id, updated);
      sendJson(res, 200, updated);
      return;
    }

    sendJson(res, 404, {
      code: "NOT_FOUND",
      message: `No route for ${method} ${url.pathname}`,
      requestId: "req_unknown_route"
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    validBearerToken,
    getRequestCount(key = "*"): number {
      return requestCounts.get(key) ?? 0;
    },
    close(): Promise<void> {
      return new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  };
}

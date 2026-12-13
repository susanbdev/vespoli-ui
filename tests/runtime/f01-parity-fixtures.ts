import {
  createSchemaValidator,
  s,
  type PrecompiledValidatorRegistry,
  type ValidationDirection
} from "@susanbdev/contracts";

export const ClosedDeploymentSchema = s.object({
  id: s.readOnly(s.string({ format: "uuid" })),
  service: s.string({ minLength: 3, maxLength: 32, pattern: "^[a-z0-9-]+$" }),
  releaseDate: s.string({ format: "date" }),
  deployedAt: s.readOnly(s.string({ format: "date-time" })),
  ownerEmail: s.string({ format: "email" }),
  artifactUri: s.string({ format: "uri" }),
  replicas: s.integer({ minimum: 1, maximum: 16 }),
  deploySecret: s.writeOnly(s.string({ minLength: 10 })),
  notes: s.nullable(s.string({ maxLength: 120 }))
});

export const OpenTelemetryEnvelopeSchema = s.object(
  {
    serverTraceId: s.readOnly(s.string({ minLength: 4 })),
    ingestApiKey: s.writeOnly(s.string({ minLength: 8 })),
    eventName: s.string({ minLength: 2 })
  },
  { additionalProperties: true }
);

export const ExclusiveTargetUnionSchema = s.union([
  s.object({
    kind: s.literal("service"),
    port: s.integer({ minimum: 1, maximum: 65535 })
  }),
  s.object({
    kind: s.literal("bucket"),
    region: s.enum(["us-east", "eu-west"])
  })
]);

export const AmbiguousUnionSchema = s.union([
  s.object(
    {
      label: s.string({ minLength: 2 })
    },
    { additionalProperties: true }
  ),
  s.object(
    {
      priority: s.integer({ minimum: 1 })
    },
    { additionalProperties: true }
  )
]);

export const RawOpenApiRecordJsonSchema: Record<string, unknown> = {
  type: "object",
  properties: {
    auditId: { type: "string", readOnly: true },
    signingSecret: { type: "string", minLength: 8, writeOnly: true },
    happenedOn: { type: "string", format: "date" }
  },
  required: ["auditId", "signingSecret", "happenedOn"],
  additionalProperties: false
};

export const PARITY_VALIDATOR_INPUTS = [
  ClosedDeploymentSchema,
  OpenTelemetryEnvelopeSchema,
  ExclusiveTargetUnionSchema,
  AmbiguousUnionSchema,
  RawOpenApiRecordJsonSchema
] as const;

export interface ParityCaseOutcome {
  readonly id: string;
  readonly expectedOk: boolean;
  readonly ok: boolean;
  readonly keywords: readonly string[];
  readonly paths: readonly string[];
}

interface SchemaNodeFixtureCase {
  readonly id: string;
  readonly kind: "node";
  readonly schema:
    | typeof ClosedDeploymentSchema
    | typeof OpenTelemetryEnvelopeSchema
    | typeof ExclusiveTargetUnionSchema
    | typeof AmbiguousUnionSchema;
  readonly direction: ValidationDirection;
  readonly payload: unknown;
  readonly expectedOk: boolean;
}

interface RawJsonFixtureCase {
  readonly id: string;
  readonly kind: "raw";
  readonly schema: Record<string, unknown>;
  readonly direction: ValidationDirection;
  readonly payload: unknown;
  readonly expectedOk: boolean;
}

type DifferentialFixtureCase = SchemaNodeFixtureCase | RawJsonFixtureCase;

const BASE_VALID_REQUEST = {
  service: "vespoli-api-01",
  releaseDate: "2024-02-29",
  ownerEmail: "ops@vespoli.dev",
  artifactUri: "https://artifacts.vespoli.dev/v1/build.tar.zst",
  replicas: 4,
  deploySecret: "super-secret-token",
  notes: null
};

const BASE_VALID_RESPONSE = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  service: "vespoli-api-01",
  releaseDate: "2024-02-29",
  deployedAt: "2024-02-29T23:59:59Z",
  ownerEmail: "ops@vespoli.dev",
  artifactUri: "https://artifacts.vespoli.dev/v1/build.tar.zst",
  replicas: 4,
  notes: "Canary green"
};

export const DIFFERENTIAL_CASES: readonly DifferentialFixtureCase[] = [
  {
    id: "pos-01-valid-request-leap-day",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: BASE_VALID_REQUEST,
    expectedOk: true
  },
  {
    id: "pos-02-valid-response-leap-timestamp",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "response",
    payload: BASE_VALID_RESPONSE,
    expectedOk: true
  },
  {
    id: "neg-03-invalid-non-leap-date-2025-02-29",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: { ...BASE_VALID_REQUEST, releaseDate: "2025-02-29" },
    expectedOk: false
  },
  {
    id: "neg-04-invalid-non-leap-datetime-2025-02-29",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "response",
    payload: { ...BASE_VALID_RESPONSE, deployedAt: "2025-02-29T12:00:00Z" },
    expectedOk: false
  },
  {
    id: "neg-05-invalid-email-format",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: { ...BASE_VALID_REQUEST, ownerEmail: "bad-email@" },
    expectedOk: false
  },
  {
    id: "neg-06-invalid-uri-format",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: { ...BASE_VALID_REQUEST, artifactUri: "not a valid uri" },
    expectedOk: false
  },
  {
    id: "neg-07-invalid-uuid-format",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "response",
    payload: {
      ...BASE_VALID_RESPONSE,
      id: "550e8400-e29b-41d4-z716-446655440000"
    },
    expectedOk: false
  },
  {
    id: "neg-08-closed-object-readonly-field-in-request",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: {
      ...BASE_VALID_REQUEST,
      id: "550e8400-e29b-41d4-a716-446655440000"
    },
    expectedOk: false
  },
  {
    id: "neg-09-closed-object-writeonly-field-in-response",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "response",
    payload: {
      ...BASE_VALID_RESPONSE,
      deploySecret: "leaked-write-only-secret"
    },
    expectedOk: false
  },
  {
    id: "pos-10-open-object-extra-custom-field-allowed",
    kind: "node",
    schema: OpenTelemetryEnvelopeSchema,
    direction: "request",
    payload: {
      ingestApiKey: "ingest-key-1234",
      eventName: "deploy.started",
      customRegionTag: "us-west"
    },
    expectedOk: true
  },
  {
    id: "neg-11-open-object-readonly-field-rejected-in-request",
    kind: "node",
    schema: OpenTelemetryEnvelopeSchema,
    direction: "request",
    payload: {
      serverTraceId: "spoofed-trace",
      ingestApiKey: "ingest-key-1234",
      eventName: "deploy.started"
    },
    expectedOk: false
  },
  {
    id: "neg-12-open-object-writeonly-field-rejected-in-response",
    kind: "node",
    schema: OpenTelemetryEnvelopeSchema,
    direction: "response",
    payload: {
      serverTraceId: "srv_trace_01",
      ingestApiKey: "leaked-api-key",
      eventName: "deploy.started"
    },
    expectedOk: false
  },
  {
    id: "neg-13-integer-rejects-float",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: { ...BASE_VALID_REQUEST, replicas: 2.5 },
    expectedOk: false
  },
  {
    id: "neg-14-pattern-rejects-uppercase",
    kind: "node",
    schema: ClosedDeploymentSchema,
    direction: "request",
    payload: { ...BASE_VALID_REQUEST, service: "UpperCaseService" },
    expectedOk: false
  },
  {
    id: "pos-15-oneof-single-branch-match",
    kind: "node",
    schema: ExclusiveTargetUnionSchema,
    direction: "default",
    payload: { kind: "bucket", region: "eu-west" },
    expectedOk: true
  },
  {
    id: "neg-16-oneof-rejects-ambiguous-dual-match",
    kind: "node",
    schema: AmbiguousUnionSchema,
    direction: "default",
    payload: { label: "both", priority: 2 },
    expectedOk: false
  },
  {
    id: "pos-17-raw-json-schema-request-valid",
    kind: "raw",
    schema: RawOpenApiRecordJsonSchema,
    direction: "request",
    payload: {
      signingSecret: "signing-secret-99",
      happenedOn: "2024-02-29"
    },
    expectedOk: true
  },
  {
    id: "neg-18-raw-json-schema-request-rejects-readonly",
    kind: "raw",
    schema: RawOpenApiRecordJsonSchema,
    direction: "request",
    payload: {
      auditId: "aud_spoof",
      signingSecret: "signing-secret-99",
      happenedOn: "2024-02-29"
    },
    expectedOk: false
  },
  {
    id: "neg-19-raw-json-schema-response-rejects-writeonly",
    kind: "raw",
    schema: RawOpenApiRecordJsonSchema,
    direction: "response",
    payload: {
      auditId: "aud_1",
      signingSecret: "leaked-signing-secret",
      happenedOn: "2024-02-29"
    },
    expectedOk: false
  },
  {
    id: "neg-20-raw-json-schema-rejects-invalid-calendar-date",
    kind: "raw",
    schema: RawOpenApiRecordJsonSchema,
    direction: "response",
    payload: {
      auditId: "aud_1",
      happenedOn: "2026-04-31"
    },
    expectedOk: false
  }
];

export function evaluateParitySuite(
  registry: PrecompiledValidatorRegistry
): readonly ParityCaseOutcome[] {
  const validator = createSchemaValidator({
    registry,
    allowDefaultRegistry: false
  });

  return DIFFERENTIAL_CASES.map((tc) => {
    const res =
      tc.kind === "node"
        ? validator.validate(tc.schema, tc.payload, { direction: tc.direction })
        : validator.validateRawJsonSchema(tc.schema, tc.payload, {
            direction: tc.direction
          });

    const keywords = Array.from(new Set(res.issues.map((i) => i.keyword))).sort();
    const paths = Array.from(new Set(res.issues.map((i) => i.instancePath))).sort();

    return {
      id: tc.id,
      expectedOk: tc.expectedOk,
      ok: res.ok,
      keywords,
      paths
    };
  });
}

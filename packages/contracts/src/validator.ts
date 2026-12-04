import AjvModule, { type ErrorObject, type ValidateFunction } from "ajv";
import addFormatsModule from "ajv-formats";
import type { InferSchema, SchemaNode } from "./schema.ts";

// Handle both ESM default and CJS interop shapes cleanly across Node, Vite, and esbuild.
const AjvCtor = (
  typeof AjvModule === "function"
    ? AjvModule
    : (AjvModule as { default: typeof AjvModule }).default
) as unknown as new (opts?: Record<string, unknown>) => {
  compile: (schema: Record<string, unknown>) => ValidateFunction;
};

const applyFormats = (
  typeof addFormatsModule === "function"
    ? addFormatsModule
    : (addFormatsModule as { default: (ajv: unknown) => void }).default
) as (ajv: unknown) => void;

export type ValidationDirection = "default" | "request" | "response";

export interface ValidationIssue {
  readonly instancePath: string;
  readonly schemaPath: string;
  readonly keyword: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T; readonly issues: readonly [] }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export class SchemaValidationError extends Error {
  readonly issues: readonly ValidationIssue[];
  readonly direction: ValidationDirection;
  readonly targetPath?: string;

  constructor(
    message: string,
    issues: readonly ValidationIssue[],
    direction: ValidationDirection = "default",
    targetPath?: string
  ) {
    super(message);
    this.name = "SchemaValidationError";
    this.issues = issues;
    this.direction = direction;
    this.targetPath = targetPath;
  }
}

export function schemaNodeToJsonSchema(
  node: SchemaNode,
  direction: ValidationDirection = "default"
): Record<string, unknown> {
  const wrapNullable = (base: Record<string, unknown>): Record<string, unknown> => {
    if (!node.nullable) return base;
    if (typeof base.type === "string") {
      const next: Record<string, unknown> = {
        ...base,
        type: [base.type, "null"]
      };
      if (Array.isArray(base.enum) && !base.enum.includes(null)) {
        next.enum = [...base.enum, null];
      }
      if ("const" in base && base.const !== null) {
        delete next.const;
        next.enum = [base.const, null];
      }
      return next;
    }
    if (Array.isArray(base.oneOf)) {
      return {
        ...base,
        oneOf: [...(base.oneOf as unknown[]), { type: "null" }]
      };
    }
    return { anyOf: [base, { type: "null" }] };
  };

  switch (node.kind) {
    case "string": {
      const out: Record<string, unknown> = { type: "string" };
      if (node.format) out.format = node.format;
      if (node.minLength !== undefined) out.minLength = node.minLength;
      if (node.maxLength !== undefined) out.maxLength = node.maxLength;
      if (node.pattern !== undefined) out.pattern = node.pattern;
      return wrapNullable(out);
    }
    case "number":
    case "integer": {
      const out: Record<string, unknown> = { type: node.kind };
      if (node.minimum !== undefined) out.minimum = node.minimum;
      if (node.maximum !== undefined) out.maximum = node.maximum;
      return wrapNullable(out);
    }
    case "boolean":
      return wrapNullable({ type: "boolean" });
    case "literal": {
      const primitiveType =
        typeof node.value === "string"
          ? "string"
          : typeof node.value === "number"
            ? "number"
            : "boolean";
      return wrapNullable({ type: primitiveType, const: node.value });
    }
    case "enum":
      return wrapNullable({ type: "string", enum: [...node.values] });
    case "array": {
      const out: Record<string, unknown> = {
        type: "array",
        items: schemaNodeToJsonSchema(node.items, direction)
      };
      if (node.minItems !== undefined) out.minItems = node.minItems;
      if (node.maxItems !== undefined) out.maxItems = node.maxItems;
      return wrapNullable(out);
    }
    case "record":
      return wrapNullable({
        type: "object",
        additionalProperties: schemaNodeToJsonSchema(node.valueSchema, direction)
      });
    case "object": {
      const props: Record<string, unknown> = {};
      const required: string[] = [];
      const forbiddenKeys: string[] = [];

      for (const [key, propSchema] of Object.entries(node.properties)) {
        if (direction === "request" && propSchema.readOnly) {
          forbiddenKeys.push(key);
          continue;
        }
        if (direction === "response" && propSchema.writeOnly) {
          forbiddenKeys.push(key);
          continue;
        }
        props[key] = schemaNodeToJsonSchema(propSchema, direction);
        if (!propSchema.optional) {
          required.push(key);
        }
      }

      const out: Record<string, unknown> = {
        type: "object",
        properties: props,
        additionalProperties: node.additionalProperties ?? false
      };
      if (required.length > 0) {
        out.required = required;
      }
      if (forbiddenKeys.length > 0 && node.additionalProperties === true) {
        out.not = {
          anyOf: forbiddenKeys.map((k) => ({ required: [k] }))
        };
      }
      return wrapNullable(out);
    }
    case "union": {
      const variants = node.variants.map((v) => schemaNodeToJsonSchema(v, direction));
      return wrapNullable({ oneOf: variants });
    }
  }
}

export interface SchemaValidator {
  validate<S extends SchemaNode, Mode extends ValidationDirection = "default">(
    schema: S,
    payload: unknown,
    options?: { direction?: Mode; targetPath?: string }
  ): ValidationResult<InferSchema<S, Mode>>;
  assertValid<S extends SchemaNode, Mode extends ValidationDirection = "default">(
    schema: S,
    payload: unknown,
    options?: { direction?: Mode; targetPath?: string }
  ): InferSchema<S, Mode>;
  validateRawJsonSchema<T = unknown>(
    jsonSchema: Record<string, unknown>,
    payload: unknown,
    targetPath?: string
  ): ValidationResult<T>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

function checkStringFormat(format: string, value: string): boolean {
  switch (format) {
    case "email":
      return EMAIL_RE.test(value);
    case "uuid":
      return UUID_RE.test(value);
    case "date":
      return DATE_RE.test(value);
    case "date-time":
      return DATE_TIME_RE.test(value);
    case "uri":
      try {
        return Boolean(new URL(value));
      } catch {
        return false;
      }
    default:
      return true;
  }
}

function validateNodeZeroEval(
  node: SchemaNode,
  value: unknown,
  direction: ValidationDirection,
  instancePath: string,
  issues: ValidationIssue[]
): void {
  if (value === null) {
    if (node.nullable) return;
    issues.push({
      instancePath,
      schemaPath: "#/nullable",
      keyword: "type",
      message: "must not be null"
    });
    return;
  }

  switch (node.kind) {
    case "string": {
      if (typeof value !== "string") {
        issues.push({
          instancePath,
          schemaPath: "#/type",
          keyword: "type",
          message: "must be string"
        });
        return;
      }
      if (node.minLength !== undefined && value.length < node.minLength) {
        issues.push({
          instancePath,
          schemaPath: "#/minLength",
          keyword: "minLength",
          message: `must NOT have fewer than ${node.minLength} characters`
        });
      }
      if (node.maxLength !== undefined && value.length > node.maxLength) {
        issues.push({
          instancePath,
          schemaPath: "#/maxLength",
          keyword: "maxLength",
          message: `must NOT have more than ${node.maxLength} characters`
        });
      }
      if (node.pattern !== undefined && !new RegExp(node.pattern).test(value)) {
        issues.push({
          instancePath,
          schemaPath: "#/pattern",
          keyword: "pattern",
          message: `must match pattern "${node.pattern}"`
        });
      }
      if (node.format !== undefined && !checkStringFormat(node.format, value)) {
        issues.push({
          instancePath,
          schemaPath: "#/format",
          keyword: "format",
          message: `must match format "${node.format}"`
        });
      }
      return;
    }
    case "number":
    case "integer": {
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        (node.kind === "integer" && !Number.isInteger(value))
      ) {
        issues.push({
          instancePath,
          schemaPath: "#/type",
          keyword: "type",
          message: `must be ${node.kind}`
        });
        return;
      }
      if (node.minimum !== undefined && value < node.minimum) {
        issues.push({
          instancePath,
          schemaPath: "#/minimum",
          keyword: "minimum",
          message: `must be >= ${node.minimum}`
        });
      }
      if (node.maximum !== undefined && value > node.maximum) {
        issues.push({
          instancePath,
          schemaPath: "#/maximum",
          keyword: "maximum",
          message: `must be <= ${node.maximum}`
        });
      }
      return;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        issues.push({
          instancePath,
          schemaPath: "#/type",
          keyword: "type",
          message: "must be boolean"
        });
      }
      return;
    }
    case "literal": {
      if (value !== node.value) {
        issues.push({
          instancePath,
          schemaPath: "#/const",
          keyword: "const",
          message: `must be equal to constant ${JSON.stringify(node.value)}`
        });
      }
      return;
    }
    case "enum": {
      if (typeof value !== "string" || !node.values.includes(value)) {
        issues.push({
          instancePath,
          schemaPath: "#/enum",
          keyword: "enum",
          message: "must be equal to one of the allowed values"
        });
      }
      return;
    }
    case "array": {
      if (!Array.isArray(value)) {
        issues.push({
          instancePath,
          schemaPath: "#/type",
          keyword: "type",
          message: "must be array"
        });
        return;
      }
      if (node.minItems !== undefined && value.length < node.minItems) {
        issues.push({
          instancePath,
          schemaPath: "#/minItems",
          keyword: "minItems",
          message: `must NOT have fewer than ${node.minItems} items`
        });
      }
      if (node.maxItems !== undefined && value.length > node.maxItems) {
        issues.push({
          instancePath,
          schemaPath: "#/maxItems",
          keyword: "maxItems",
          message: `must NOT have more than ${node.maxItems} items`
        });
      }
      const basePrefix = instancePath === "/" ? "" : instancePath;
      for (let idx = 0; idx < value.length; idx += 1) {
        validateNodeZeroEval(
          node.items,
          value[idx],
          direction,
          `${basePrefix}/${idx}`,
          issues
        );
      }
      return;
    }
    case "record": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        issues.push({
          instancePath,
          schemaPath: "#/type",
          keyword: "type",
          message: "must be object"
        });
        return;
      }
      const basePrefix = instancePath === "/" ? "" : instancePath;
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        validateNodeZeroEval(
          node.valueSchema,
          v,
          direction,
          `${basePrefix}/${k}`,
          issues
        );
      }
      return;
    }
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        issues.push({
          instancePath,
          schemaPath: "#/type",
          keyword: "type",
          message: "must be object"
        });
        return;
      }
      const obj = value as Record<string, unknown>;
      const basePrefix = instancePath === "/" ? "" : instancePath;
      const allowedKeys = new Set<string>();

      for (const [key, propSchema] of Object.entries(node.properties)) {
        if (direction === "request" && propSchema.readOnly) continue;
        if (direction === "response" && propSchema.writeOnly) continue;
        allowedKeys.add(key);

        if (!(key in obj) || obj[key] === undefined) {
          if (!propSchema.optional) {
            issues.push({
              instancePath,
              schemaPath: "#/required",
              keyword: "required",
              message: `must have required property '${key}'`
            });
          }
          continue;
        }
        validateNodeZeroEval(
          propSchema,
          obj[key],
          direction,
          `${basePrefix}/${key}`,
          issues
        );
      }

      if ((node.additionalProperties ?? false) === false) {
        for (const actualKey of Object.keys(obj)) {
          if (!allowedKeys.has(actualKey) && obj[actualKey] !== undefined) {
            issues.push({
              instancePath,
              schemaPath: "#/additionalProperties",
              keyword: "additionalProperties",
              message: `must NOT have additional property '${actualKey}'`
            });
          }
        }
      }
      return;
    }
    case "union": {
      let matchedCount = 0;
      for (const variant of node.variants) {
        const subIssues: ValidationIssue[] = [];
        validateNodeZeroEval(variant, value, direction, instancePath, subIssues);
        if (subIssues.length === 0) {
          matchedCount += 1;
        }
      }
      if (matchedCount !== 1) {
        issues.push({
          instancePath,
          schemaPath: "#/oneOf",
          keyword: "oneOf",
          message: "must match exactly one schema in oneOf"
        });
      }
      return;
    }
  }
}

function validateRawJsonZeroEval(
  schema: Record<string, unknown>,
  value: unknown,
  instancePath: string,
  issues: ValidationIssue[]
): void {
  const schemaType = schema.type;
  if (value === null) {
    const allowsNull =
      schema.nullable === true ||
      schemaType === "null" ||
      (Array.isArray(schemaType) && schemaType.includes("null"));
    if (!allowsNull) {
      issues.push({
        instancePath,
        schemaPath: "#/type",
        keyword: "type",
        message: "must not be null"
      });
    }
    return;
  }

  const primaryType = Array.isArray(schemaType)
    ? schemaType.find((t) => t !== "null")
    : schemaType;

  if (primaryType === "string" && typeof value !== "string") {
    issues.push({ instancePath, schemaPath: "#/type", keyword: "type", message: "must be string" });
    return;
  }
  if (
    (primaryType === "number" || primaryType === "integer") &&
    (typeof value !== "number" ||
      !Number.isFinite(value) ||
      (primaryType === "integer" && !Number.isInteger(value)))
  ) {
    issues.push({
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      message: `must be ${String(primaryType)}`
    });
    return;
  }
  if (primaryType === "boolean" && typeof value !== "boolean") {
    issues.push({ instancePath, schemaPath: "#/type", keyword: "type", message: "must be boolean" });
    return;
  }
  if (primaryType === "object") {
    if (typeof value !== "object" || Array.isArray(value)) {
      issues.push({ instancePath, schemaPath: "#/type", keyword: "type", message: "must be object" });
      return;
    }
    const obj = value as Record<string, unknown>;
    const reqList = Array.isArray(schema.required) ? (schema.required as string[]) : [];
    for (const reqKey of reqList) {
      if (!(reqKey in obj) || obj[reqKey] === undefined) {
        issues.push({
          instancePath,
          schemaPath: "#/required",
          keyword: "required",
          message: `must have required property '${reqKey}'`
        });
      }
    }
    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const basePrefix = instancePath === "/" ? "" : instancePath;
    for (const [k, propSchema] of Object.entries(props)) {
      if (k in obj && obj[k] !== undefined) {
        validateRawJsonZeroEval(propSchema, obj[k], `${basePrefix}/${k}`, issues);
      }
    }
  }
}

export function createSchemaValidator(): SchemaValidator {
  let ajvInstance: { compile: (schema: Record<string, unknown>) => ValidateFunction } | null = null;
  let jitUnavailable = false;

  const ensureAjv = () => {
    if (jitUnavailable) return null;
    if (ajvInstance) return ajvInstance;
    try {
      const inst = new AjvCtor({
        allErrors: true,
        strict: false,
        allowUnionTypes: true
      });
      applyFormats(inst);
      // Probe whether dynamic code generation is permitted in this V8 isolate (blocked in workerd & strict CSP)
      inst.compile({ type: "string" });
      ajvInstance = inst;
      return inst;
    } catch {
      jitUnavailable = true;
      return null;
    }
  };

  const cacheByDirection: Record<ValidationDirection, WeakMap<SchemaNode, ValidateFunction>> = {
    default: new WeakMap(),
    request: new WeakMap(),
    response: new WeakMap()
  };
  const rawCache = new WeakMap<Record<string, unknown>, ValidateFunction>();

  const toIssues = (errors: ErrorObject[] | null | undefined): ValidationIssue[] =>
    (errors ?? []).map((err) => ({
      instancePath: err.instancePath || "/",
      schemaPath: err.schemaPath,
      keyword: err.keyword,
      message: err.message ?? "Schema validation failed"
    }));

  return {
    validate<S extends SchemaNode, Mode extends ValidationDirection = "default">(
      schema: S,
      payload: unknown,
      options?: { direction?: Mode; targetPath?: string }
    ): ValidationResult<InferSchema<S, Mode>> {
      const direction = (options?.direction ?? "default") as Mode;
      const ajv = ensureAjv();
      if (ajv) {
        try {
          const map = cacheByDirection[direction];
          let fn = map.get(schema);
          if (!fn) {
            fn = ajv.compile(schemaNodeToJsonSchema(schema, direction));
            map.set(schema, fn);
          }
          if (fn(payload)) {
            return { ok: true, value: payload as InferSchema<S, Mode>, issues: [] };
          }
          return { ok: false, issues: toIssues(fn.errors) };
        } catch {
          jitUnavailable = true;
        }
      }

      const issues: ValidationIssue[] = [];
      validateNodeZeroEval(schema, payload, direction, "/", issues);
      if (issues.length === 0) {
        return { ok: true, value: payload as InferSchema<S, Mode>, issues: [] };
      }
      return { ok: false, issues };
    },

    assertValid<S extends SchemaNode, Mode extends ValidationDirection = "default">(
      schema: S,
      payload: unknown,
      options?: { direction?: Mode; targetPath?: string }
    ): InferSchema<S, Mode> {
      const res = this.validate(schema, payload, options);
      if (!res.ok) {
        const summary = res.issues
          .slice(0, 3)
          .map((i) => `${i.instancePath} ${i.message}`)
          .join("; ");
        throw new SchemaValidationError(
          `Contract validation failed${options?.targetPath ? ` at ${options.targetPath}` : ""}: ${summary}`,
          res.issues,
          options?.direction ?? "default",
          options?.targetPath
        );
      }
      return res.value;
    },

    validateRawJsonSchema<T = unknown>(
      jsonSchema: Record<string, unknown>,
      payload: unknown
    ): ValidationResult<T> {
      const ajv = ensureAjv();
      if (ajv) {
        try {
          let fn = rawCache.get(jsonSchema);
          if (!fn) {
            fn = ajv.compile(jsonSchema);
            rawCache.set(jsonSchema, fn);
          }
          if (fn(payload)) {
            return { ok: true, value: payload as T, issues: [] };
          }
          return { ok: false, issues: toIssues(fn.errors) };
        } catch {
          jitUnavailable = true;
        }
      }

      const issues: ValidationIssue[] = [];
      validateRawJsonZeroEval(jsonSchema, payload, "/", issues);
      if (issues.length === 0) {
        return { ok: true, value: payload as T, issues: [] };
      }
      return { ok: false, issues };
    }
  };
}

let sharedValidator: SchemaValidator | null = null;

export function getSharedValidator(): SchemaValidator {
  if (!sharedValidator) {
    sharedValidator = createSchemaValidator();
  }
  return sharedValidator;
}

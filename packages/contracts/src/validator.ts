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

export function createSchemaValidator(): SchemaValidator {
  const ajv = new AjvCtor({
    allErrors: true,
    strict: false,
    allowUnionTypes: true
  });
  applyFormats(ajv);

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

  const getCompiled = (schema: SchemaNode, direction: ValidationDirection): ValidateFunction => {
    const map = cacheByDirection[direction];
    const cached = map.get(schema);
    if (cached) return cached;
    const jsonSchema = schemaNodeToJsonSchema(schema, direction);
    const fn = ajv.compile(jsonSchema);
    map.set(schema, fn);
    return fn;
  };

  return {
    validate<S extends SchemaNode, Mode extends ValidationDirection = "default">(
      schema: S,
      payload: unknown,
      options?: { direction?: Mode; targetPath?: string }
    ): ValidationResult<InferSchema<S, Mode>> {
      const direction = (options?.direction ?? "default") as Mode;
      const fn = getCompiled(schema, direction);
      const valid = fn(payload);
      if (valid) {
        return {
          ok: true,
          value: payload as InferSchema<S, Mode>,
          issues: []
        };
      }
      return {
        ok: false,
        issues: toIssues(fn.errors)
      };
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
      let fn = rawCache.get(jsonSchema);
      if (!fn) {
        fn = ajv.compile(jsonSchema);
        rawCache.set(jsonSchema, fn);
      }
      if (fn(payload)) {
        return { ok: true, value: payload as T, issues: [] };
      }
      return { ok: false, issues: toIssues(fn.errors) };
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

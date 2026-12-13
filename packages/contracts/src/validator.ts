import { sha256Hex } from "./openapi.ts";
import type { InferSchema, SchemaNode } from "./schema.ts";

export const SUPPORTED_STRING_FORMATS = [
  "date-time",
  "date",
  "email",
  "uri",
  "uuid"
] as const;

export type SupportedStringFormat = (typeof SUPPORTED_STRING_FORMATS)[number];

const SUPPORTED_FORMAT_SET = new Set<string>(SUPPORTED_STRING_FORMATS);

const SUPPORTED_JSON_SCHEMA_KEYWORDS = new Set<string>([
  "$schema",
  "$id",
  "title",
  "description",
  "type",
  "nullable",
  "properties",
  "propertyNames",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "enum",
  "const",
  "oneOf",
  "anyOf",
  "allOf",
  "not",
  "readOnly",
  "writeOnly"
]);

const SUPPORTED_PRIMITIVE_TYPES = new Set<string>([
  "string",
  "number",
  "integer",
  "boolean",
  "object",
  "array",
  "null"
]);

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

export interface RawValidatorError {
  readonly instancePath?: string;
  readonly schemaPath?: string;
  readonly keyword?: string;
  readonly message?: string;
}

export interface PrecompiledValidateFn {
  (data: unknown): boolean;
  errors?: readonly RawValidatorError[] | null;
}

export type PrecompiledValidatorRegistry = Readonly<
  Record<string, PrecompiledValidateFn>
>;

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

export class UnsupportedSchemaConstructError extends Error {
  readonly pointer: string;
  readonly construct: string;

  constructor(construct: string, pointer: string, detail: string) {
    super(`Unsupported schema construct "${construct}" at ${pointer}: ${detail}`);
    this.name = "UnsupportedSchemaConstructError";
    this.pointer = pointer;
    this.construct = construct;
  }
}

export class MissingPrecompiledValidatorError extends Error {
  readonly validatorKey: string;
  readonly targetPath?: string;

  constructor(validatorKey: string, targetPath?: string) {
    const loc = targetPath ? ` at ${targetPath}` : "";
    super(
      `Missing precompiled standalone validator "${validatorKey}"${loc}. ` +
        `Generate CSP-safe standalone validators at build time via generateStandaloneValidators(...) ` +
        `from "@susanbdev/contracts/codegen" and pass { registry } to createSchemaValidator({ registry }).`
    );
    this.name = "MissingPrecompiledValidatorError";
    this.validatorKey = validatorKey;
    this.targetPath = targetPath;
  }
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function isPrimitiveLiteral(val: unknown): boolean {
  return (
    val === null ||
    typeof val === "string" ||
    typeof val === "number" ||
    typeof val === "boolean"
  );
}

export function assertSupportedJsonSchema(
  schema: Record<string, unknown>,
  pointer = "#"
): void {
  if (!isPlainRecord(schema)) {
    throw new UnsupportedSchemaConstructError(
      "non-object-schema",
      pointer,
      "Schema must be a plain JSON Schema object"
    );
  }

  if ("$ref" in schema) {
    throw new UnsupportedSchemaConstructError(
      "$ref",
      `${pointer}/$ref`,
      `External or unresolved $ref "${String(schema.$ref)}" must be bundled before validation`
    );
  }

  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_JSON_SCHEMA_KEYWORDS.has(key)) {
      throw new UnsupportedSchemaConstructError(
        key,
        `${pointer}/${key}`,
        `Unknown or unsupported JSON Schema keyword "${key}"; silent constraint omission is prohibited`
      );
    }
  }

  const hasStructuralConstraint =
    "type" in schema ||
    "const" in schema ||
    "enum" in schema ||
    "oneOf" in schema ||
    "anyOf" in schema ||
    "allOf" in schema ||
    "not" in schema;

  if (!hasStructuralConstraint) {
    throw new UnsupportedSchemaConstructError(
      "untyped-schema",
      pointer,
      "Wildcard schema without type, const, enum, oneOf, anyOf, allOf, or not is prohibited"
    );
  }

  let includesArray = false;
  let includesObject = false;

  if ("type" in schema) {
    if (typeof schema.type === "string") {
      if (!SUPPORTED_PRIMITIVE_TYPES.has(schema.type)) {
        throw new UnsupportedSchemaConstructError(
          "type",
          `${pointer}/type`,
          `Unsupported JSON Schema type "${schema.type}"`
        );
      }
      includesArray = schema.type === "array";
      includesObject = schema.type === "object";
    } else if (Array.isArray(schema.type)) {
      if (schema.type.length === 0) {
        throw new UnsupportedSchemaConstructError(
          "type",
          `${pointer}/type`,
          "Empty type array is prohibited"
        );
      }
      const nonNull: string[] = [];
      for (const item of schema.type) {
        if (typeof item !== "string" || !SUPPORTED_PRIMITIVE_TYPES.has(item)) {
          throw new UnsupportedSchemaConstructError(
            "type",
            `${pointer}/type`,
            `Invalid type member "${String(item)}"`
          );
        }
        if (item !== "null") nonNull.push(item);
      }
      if (nonNull.length > 1) {
        throw new UnsupportedSchemaConstructError(
          "type",
          `${pointer}/type`,
          `Multi-primitive type union [${schema.type.join(", ")}] requires explicit oneOf/anyOf`
        );
      }
      includesArray = nonNull[0] === "array";
      includesObject = nonNull[0] === "object";
    } else {
      throw new UnsupportedSchemaConstructError(
        "type",
        `${pointer}/type`,
        "Keyword \"type\" must be a string or array of strings"
      );
    }
  }

  if ("format" in schema && schema.format !== undefined) {
    if (
      typeof schema.format !== "string" ||
      !SUPPORTED_FORMAT_SET.has(schema.format)
    ) {
      throw new UnsupportedSchemaConstructError(
        "format",
        `${pointer}/format`,
        `Unsupported format "${String(schema.format)}"; supported formats are ${SUPPORTED_STRING_FORMATS.join(", ")}`
      );
    }
  }

  if ("pattern" in schema && schema.pattern !== undefined) {
    if (typeof schema.pattern !== "string") {
      throw new UnsupportedSchemaConstructError(
        "pattern",
        `${pointer}/pattern`,
        "Keyword \"pattern\" must be a string regular expression"
      );
    }
    try {
      new RegExp(schema.pattern, "u");
    } catch (err) {
      throw new UnsupportedSchemaConstructError(
        "pattern",
        `${pointer}/pattern`,
        `Invalid regular expression "${schema.pattern}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if ("const" in schema && !isPrimitiveLiteral(schema.const)) {
    throw new UnsupportedSchemaConstructError(
      "const",
      `${pointer}/const`,
      "Keyword \"const\" must be a string, number, boolean, or null literal"
    );
  }

  if ("enum" in schema) {
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
      throw new UnsupportedSchemaConstructError(
        "enum",
        `${pointer}/enum`,
        "Keyword \"enum\" must be a non-empty array of primitive literals"
      );
    }
    for (let i = 0; i < schema.enum.length; i += 1) {
      if (!isPrimitiveLiteral(schema.enum[i])) {
        throw new UnsupportedSchemaConstructError(
          "enum",
          `${pointer}/enum/${i}`,
          "Enum members must be string, number, boolean, or null literals"
        );
      }
    }
  }

  if (includesArray) {
    if (!isPlainRecord(schema.items)) {
      throw new UnsupportedSchemaConstructError(
        "items",
        `${pointer}/items`,
        "Array schema must declare an object \"items\" schema"
      );
    }
  }
  if ("items" in schema && schema.items !== undefined) {
    if (!isPlainRecord(schema.items)) {
      throw new UnsupportedSchemaConstructError(
        "items",
        `${pointer}/items`,
        "Tuple or boolean \"items\" schemas are unsupported; use an object schema"
      );
    }
    assertSupportedJsonSchema(schema.items, `${pointer}/items`);
  }

  if (includesObject) {
    const propCount = isPlainRecord(schema.properties)
      ? Object.keys(schema.properties).length
      : 0;
    const reqCount = Array.isArray(schema.required) ? schema.required.length : 0;
    if (
      schema.additionalProperties === true &&
      propCount === 0 &&
      reqCount === 0 &&
      !("not" in schema) &&
      !("propertyNames" in schema)
    ) {
      throw new UnsupportedSchemaConstructError(
        "untyped-open-object",
        pointer,
        "Untyped open object ({ type: \"object\", additionalProperties: true }) without properties or value schema is prohibited"
      );
    }
  }

  if ("propertyNames" in schema && schema.propertyNames !== undefined) {
    if (!isPlainRecord(schema.propertyNames)) {
      throw new UnsupportedSchemaConstructError(
        "propertyNames",
        `${pointer}/propertyNames`,
        "Keyword \"propertyNames\" must be a schema object"
      );
    }
    assertSupportedJsonSchema(schema.propertyNames, `${pointer}/propertyNames`);
  }

  if ("properties" in schema && schema.properties !== undefined) {
    if (!isPlainRecord(schema.properties)) {
      throw new UnsupportedSchemaConstructError(
        "properties",
        `${pointer}/properties`,
        "Keyword \"properties\" must be an object map"
      );
    }
    for (const [propName, propSchema] of Object.entries(schema.properties)) {
      if (!isPlainRecord(propSchema)) {
        throw new UnsupportedSchemaConstructError(
          "properties",
          `${pointer}/properties/${propName}`,
          "Property schema must be an object"
        );
      }
      assertSupportedJsonSchema(propSchema, `${pointer}/properties/${propName}`);
    }
  }

  if (
    "additionalProperties" in schema &&
    schema.additionalProperties !== undefined &&
    typeof schema.additionalProperties !== "boolean"
  ) {
    if (!isPlainRecord(schema.additionalProperties)) {
      throw new UnsupportedSchemaConstructError(
        "additionalProperties",
        `${pointer}/additionalProperties`,
        "Keyword \"additionalProperties\" must be a boolean or schema object"
      );
    }
    assertSupportedJsonSchema(
      schema.additionalProperties,
      `${pointer}/additionalProperties`
    );
  }

  for (const combinator of ["oneOf", "anyOf", "allOf"] as const) {
    if (combinator in schema && schema[combinator] !== undefined) {
      const list = schema[combinator];
      if (!Array.isArray(list) || list.length === 0) {
        throw new UnsupportedSchemaConstructError(
          combinator,
          `${pointer}/${combinator}`,
          `Keyword "${combinator}" must be a non-empty array of schemas`
        );
      }
      for (let i = 0; i < list.length; i += 1) {
        const sub = list[i];
        if (!isPlainRecord(sub)) {
          throw new UnsupportedSchemaConstructError(
            combinator,
            `${pointer}/${combinator}/${i}`,
            `Member of "${combinator}" must be a schema object`
          );
        }
        assertSupportedJsonSchema(sub, `${pointer}/${combinator}/${i}`);
      }
    }
  }

  if ("not" in schema && schema.not !== undefined) {
    if (!isPlainRecord(schema.not)) {
      throw new UnsupportedSchemaConstructError(
        "not",
        `${pointer}/not`,
        "Keyword \"not\" must be a schema object"
      );
    }
    assertSupportedNotClause(schema.not, `${pointer}/not`);
  }
}

function assertSupportedNotClause(
  notSchema: Record<string, unknown>,
  pointer: string
): void {
  // Permit directional forbidden-key guards `{ required: ["field"] }` and `{ anyOf: [{ required: ["field"] }] }`
  const keys = Object.keys(notSchema);
  if (
    keys.length === 1 &&
    keys[0] === "required" &&
    Array.isArray(notSchema.required) &&
    notSchema.required.length > 0 &&
    notSchema.required.every((k) => typeof k === "string")
  ) {
    return;
  }
  if (
    keys.length === 1 &&
    keys[0] === "anyOf" &&
    Array.isArray(notSchema.anyOf) &&
    notSchema.anyOf.length > 0
  ) {
    for (let i = 0; i < notSchema.anyOf.length; i += 1) {
      const sub = notSchema.anyOf[i];
      if (!isPlainRecord(sub)) {
        throw new UnsupportedSchemaConstructError(
          "not",
          `${pointer}/anyOf/${i}`,
          "Member of \"not.anyOf\" must be a schema object"
        );
      }
      assertSupportedNotClause(sub, `${pointer}/anyOf/${i}`);
    }
    return;
  }
  assertSupportedJsonSchema(notSchema, pointer);
}

export function applyDirectionToJsonSchema(
  schema: Record<string, unknown>,
  direction: ValidationDirection = "default",
  pointer = "#"
): Record<string, unknown> {
  assertSupportedJsonSchema(schema, pointer);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "readOnly" || k === "writeOnly" || k === "nullable") {
      continue;
    }
    out[k] = v;
  }

  if (schema.nullable === true) {
    if (typeof out.type === "string" && out.type !== "null") {
      out.type = [out.type, "null"];
      if (Array.isArray(out.enum) && !out.enum.includes(null)) {
        out.enum = [...out.enum, null];
      }
      if ("const" in out && out.const !== null) {
        const val = out.const;
        delete out.const;
        out.enum = [val, null];
      }
    } else if (Array.isArray(out.oneOf)) {
      out.oneOf = [...(out.oneOf as unknown[]), { type: "null" }];
    }
  }

  if (isPlainRecord(out.items)) {
    out.items = applyDirectionToJsonSchema(out.items, direction, `${pointer}/items`);
  }

  if (isPlainRecord(out.additionalProperties)) {
    out.additionalProperties = applyDirectionToJsonSchema(
      out.additionalProperties,
      direction,
      `${pointer}/additionalProperties`
    );
  }

  for (const combinator of ["oneOf", "anyOf", "allOf"] as const) {
    if (Array.isArray(out[combinator])) {
      out[combinator] = (out[combinator] as Record<string, unknown>[]).map(
        (sub, idx) =>
          applyDirectionToJsonSchema(sub, direction, `${pointer}/${combinator}/${idx}`)
      );
    }
  }

  if (isPlainRecord(schema.properties)) {
    const nextProps: Record<string, unknown> = {};
    const forbiddenKeys: string[] = [];

    for (const [propName, rawProp] of Object.entries(schema.properties)) {
      const propObj = rawProp as Record<string, unknown>;
      if (direction === "request" && propObj.readOnly === true) {
        forbiddenKeys.push(propName);
        continue;
      }
      if (direction === "response" && propObj.writeOnly === true) {
        forbiddenKeys.push(propName);
        continue;
      }
      nextProps[propName] = applyDirectionToJsonSchema(
        propObj,
        direction,
        `${pointer}/properties/${propName}`
      );
    }

    out.properties = nextProps;

    if (Array.isArray(schema.required)) {
      const forbiddenSet = new Set(forbiddenKeys);
      const nextReq = (schema.required as string[]).filter(
        (k) => !forbiddenSet.has(k)
      );
      if (nextReq.length > 0) {
        out.required = nextReq;
      } else {
        delete out.required;
      }
    }

    if (forbiddenKeys.length > 0) {
      const directionalPropGuard = {
        type: "string",
        not: {
          type: "string",
          enum: forbiddenKeys.sort()
        }
      };
      if (isPlainRecord(out.propertyNames)) {
        const prevPropNames = out.propertyNames;
        delete out.propertyNames;
        const prevAllOf = Array.isArray(out.allOf) ? (out.allOf as unknown[]) : [];
        out.allOf = [
          ...prevAllOf,
          { type: "object", propertyNames: prevPropNames },
          { type: "object", propertyNames: directionalPropGuard }
        ];
      } else {
        out.propertyNames = directionalPropGuard;
      }
    }
  }

  return out;
}

export function schemaNodeToJsonSchema(
  node: SchemaNode,
  direction: ValidationDirection = "default"
): Record<string, unknown> {
  if (!isPlainRecord(node) || typeof node.kind !== "string") {
    throw new UnsupportedSchemaConstructError(
      "schema-node",
      "#",
      "Invalid SchemaNode object"
    );
  }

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

  let emitted: Record<string, unknown>;

  switch (node.kind) {
    case "string": {
      const out: Record<string, unknown> = { type: "string" };
      if (node.format !== undefined) {
        if (!SUPPORTED_FORMAT_SET.has(node.format)) {
          throw new UnsupportedSchemaConstructError(
            "format",
            "#/format",
            `Unsupported string format "${String(node.format)}"; supported formats are ${SUPPORTED_STRING_FORMATS.join(", ")}`
          );
        }
        out.format = node.format;
      }
      if (node.minLength !== undefined) out.minLength = node.minLength;
      if (node.maxLength !== undefined) out.maxLength = node.maxLength;
      if (node.pattern !== undefined) out.pattern = node.pattern;
      emitted = wrapNullable(out);
      break;
    }
    case "number":
    case "integer": {
      const out: Record<string, unknown> = { type: node.kind };
      if (node.minimum !== undefined) out.minimum = node.minimum;
      if (node.maximum !== undefined) out.maximum = node.maximum;
      emitted = wrapNullable(out);
      break;
    }
    case "boolean":
      emitted = wrapNullable({ type: "boolean" });
      break;
    case "literal": {
      const primitiveType =
        typeof node.value === "string"
          ? "string"
          : typeof node.value === "number"
            ? "number"
            : typeof node.value === "boolean"
              ? "boolean"
              : null;
      if (!primitiveType) {
        throw new UnsupportedSchemaConstructError(
          "literal",
          "#/const",
          "Literal schema value must be string, number, or boolean"
        );
      }
      emitted = wrapNullable({ type: primitiveType, const: node.value });
      break;
    }
    case "enum":
      if (!Array.isArray(node.values) || node.values.length === 0) {
        throw new UnsupportedSchemaConstructError(
          "enum",
          "#/enum",
          "Enum schema must declare at least one string literal"
        );
      }
      emitted = wrapNullable({ type: "string", enum: [...node.values] });
      break;
    case "array": {
      const out: Record<string, unknown> = {
        type: "array",
        items: schemaNodeToJsonSchema(node.items, direction)
      };
      if (node.minItems !== undefined) out.minItems = node.minItems;
      if (node.maxItems !== undefined) out.maxItems = node.maxItems;
      emitted = wrapNullable(out);
      break;
    }
    case "record":
      emitted = wrapNullable({
        type: "object",
        additionalProperties: schemaNodeToJsonSchema(node.valueSchema, direction)
      });
      break;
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
      if (forbiddenKeys.length > 0) {
        out.propertyNames = {
          type: "string",
          not: {
            type: "string",
            enum: forbiddenKeys.sort()
          }
        };
      }
      emitted = wrapNullable(out);
      break;
    }
    case "union": {
      if (!Array.isArray(node.variants) || node.variants.length === 0) {
        throw new UnsupportedSchemaConstructError(
          "union",
          "#/oneOf",
          "Union schema must declare at least one variant"
        );
      }
      const variants = node.variants.map((v) =>
        schemaNodeToJsonSchema(v, direction)
      );
      emitted = wrapNullable({ oneOf: variants });
      break;
    }
    default: {
      const unknownKind = String((node as { kind?: unknown }).kind);
      throw new UnsupportedSchemaConstructError(
        unknownKind,
        "#",
        `Unknown SchemaNode kind "${unknownKind}"`
      );
    }
  }

  assertSupportedJsonSchema(emitted);
  return emitted;
}

export function canonicalizeSchemaJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeSchemaJson(item)).join(",")}]`;
  }
  const rec = value as Record<string, unknown>;
  const sortedKeys = Object.keys(rec)
    .filter((k) => rec[k] !== undefined)
    .sort();
  return `{${sortedKeys
    .map((k) => `${JSON.stringify(k)}:${canonicalizeSchemaJson(rec[k])}`)
    .join(",")}}`;
}

export function computeValidatorKey(
  jsonSchema: Record<string, unknown>,
  direction: ValidationDirection = "default"
): string {
  const normalized = applyDirectionToJsonSchema(jsonSchema, direction);
  assertSupportedJsonSchema(normalized);
  return `v_${sha256Hex(canonicalizeSchemaJson(normalized)).slice(0, 32)}`;
}

export interface RawValidationOptions {
  readonly direction?: ValidationDirection;
  readonly targetPath?: string;
}

export interface SchemaValidator {
  validate<S extends SchemaNode, Mode extends ValidationDirection = "default">(
    schema: S,
    payload: unknown,
    options?: { readonly direction?: Mode; readonly targetPath?: string }
  ): ValidationResult<InferSchema<S, Mode>>;
  assertValid<S extends SchemaNode, Mode extends ValidationDirection = "default">(
    schema: S,
    payload: unknown,
    options?: { readonly direction?: Mode; readonly targetPath?: string }
  ): InferSchema<S, Mode>;
  validateRawJsonSchema<T = unknown>(
    jsonSchema: Record<string, unknown>,
    payload: unknown,
    options?: string | RawValidationOptions
  ): ValidationResult<T>;
}

export interface CreateSchemaValidatorOptions {
  readonly registry?: PrecompiledValidatorRegistry;
  readonly allowDefaultRegistry?: boolean;
}

const defaultPrecompiledRegistry = new Map<string, PrecompiledValidateFn>();

export function registerPrecompiledValidators(
  registry: PrecompiledValidatorRegistry
): void {
  for (const [key, fn] of Object.entries(registry)) {
    if (typeof fn === "function") {
      defaultPrecompiledRegistry.set(key, fn);
    }
  }
}

function toValidationIssues(
  errors: readonly RawValidatorError[] | null | undefined
): ValidationIssue[] {
  return (errors ?? []).map((err) => ({
    instancePath: err.instancePath || "/",
    schemaPath: err.schemaPath ?? "#",
    keyword: err.keyword ?? "validation",
    message: err.message ?? "Schema validation failed"
  }));
}

export function createSchemaValidator(
  options?: CreateSchemaValidatorOptions
): SchemaValidator {
  const explicitRegistry = options?.registry;
  const allowDefault = options?.allowDefaultRegistry ?? true;

  const keyCacheByDirection: Record<
    ValidationDirection,
    WeakMap<SchemaNode, string>
  > = {
    default: new WeakMap(),
    request: new WeakMap(),
    response: new WeakMap()
  };

  const resolveValidateFn = (
    key: string,
    targetPath?: string
  ): PrecompiledValidateFn => {
    const fromExplicit = explicitRegistry?.[key];
    if (typeof fromExplicit === "function") {
      return fromExplicit;
    }
    if (allowDefault) {
      const fromDefault = defaultPrecompiledRegistry.get(key);
      if (typeof fromDefault === "function") {
        return fromDefault;
      }
    }
    throw new MissingPrecompiledValidatorError(key, targetPath);
  };

  return {
    validate<S extends SchemaNode, Mode extends ValidationDirection = "default">(
      schema: S,
      payload: unknown,
      callOpts?: { readonly direction?: Mode; readonly targetPath?: string }
    ): ValidationResult<InferSchema<S, Mode>> {
      const direction = (callOpts?.direction ?? "default") as Mode;
      const cache = keyCacheByDirection[direction];
      let key = cache.get(schema);
      if (!key) {
        const jsonSchema = schemaNodeToJsonSchema(schema, direction);
        key = `v_${sha256Hex(canonicalizeSchemaJson(jsonSchema)).slice(0, 32)}`;
        cache.set(schema, key);
      }
      const fn = resolveValidateFn(key, callOpts?.targetPath);
      if (fn(payload)) {
        return { ok: true, value: payload as InferSchema<S, Mode>, issues: [] };
      }
      return { ok: false, issues: toValidationIssues(fn.errors) };
    },

    assertValid<
      S extends SchemaNode,
      Mode extends ValidationDirection = "default"
    >(
      schema: S,
      payload: unknown,
      callOpts?: { readonly direction?: Mode; readonly targetPath?: string }
    ): InferSchema<S, Mode> {
      const res = this.validate(schema, payload, callOpts);
      if (!res.ok) {
        const summary = res.issues
          .slice(0, 3)
          .map((i) => `${i.instancePath} ${i.message}`)
          .join("; ");
        throw new SchemaValidationError(
          `Contract validation failed${callOpts?.targetPath ? ` at ${callOpts.targetPath}` : ""}: ${summary}`,
          res.issues,
          callOpts?.direction ?? "default",
          callOpts?.targetPath
        );
      }
      return res.value;
    },

    validateRawJsonSchema<T = unknown>(
      jsonSchema: Record<string, unknown>,
      payload: unknown,
      callOpts?: string | RawValidationOptions
    ): ValidationResult<T> {
      const direction =
        typeof callOpts === "object" && callOpts?.direction
          ? callOpts.direction
          : "default";
      const targetPath =
        typeof callOpts === "string" ? callOpts : callOpts?.targetPath;
      const key = computeValidatorKey(jsonSchema, direction);
      const fn = resolveValidateFn(key, targetPath);
      if (fn(payload)) {
        return { ok: true, value: payload as T, issues: [] };
      }
      return { ok: false, issues: toValidationIssues(fn.errors) };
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

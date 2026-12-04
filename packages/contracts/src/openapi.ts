import type {
  ControllerDefinition,
  HttpMethod,
  ObjectSchemaNode,
  RouteDefinition,
  SchemaNode
} from "./schema.ts";

export type OpenApiVersion = "3.0.3" | "3.1.0";

export interface OpenApiInfo {
  readonly title: string;
  readonly version: string;
  readonly description?: string;
}

export interface ApiContractSpec {
  readonly info: OpenApiInfo;
  readonly servers?: readonly { readonly url: string; readonly description?: string }[];
  readonly controllers: readonly ControllerDefinition[];
}

export interface OpenApiParameterObject {
  readonly name: string;
  readonly in: "path" | "query" | "header";
  readonly required: boolean;
  readonly description?: string;
  readonly schema: Record<string, unknown>;
}

export interface OpenApiMediaTypeObject {
  readonly schema?: Record<string, unknown>;
}

export interface OpenApiRequestBodyObject {
  readonly description?: string;
  readonly required: boolean;
  readonly content: Readonly<Record<string, OpenApiMediaTypeObject>>;
}

export interface OpenApiResponseObject {
  readonly description: string;
  readonly content?: Readonly<Record<string, OpenApiMediaTypeObject>>;
}

export interface OpenApiOperationObject {
  readonly operationId: string;
  readonly summary: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly security?: readonly Record<string, readonly string[]>[];
  readonly parameters?: readonly OpenApiParameterObject[];
  readonly requestBody?: OpenApiRequestBodyObject;
  readonly responses: Readonly<Record<string, OpenApiResponseObject>>;
  readonly "x-vui-pagination"?: {
    readonly style: "cursor" | "offset";
  };
}

export type OpenApiPathItemObject = Partial<
  Record<Lowercase<HttpMethod>, OpenApiOperationObject>
>;

export interface OpenApiDocument {
  readonly openapi: OpenApiVersion;
  readonly jsonSchemaDialect?: string;
  readonly info: OpenApiInfo;
  readonly servers?: readonly { readonly url: string; readonly description?: string }[];
  readonly paths: Readonly<Record<string, OpenApiPathItemObject>>;
  readonly components: {
    readonly schemas: Readonly<Record<string, Record<string, unknown>>>;
    readonly securitySchemes?: Readonly<Record<string, Record<string, unknown>>>;
  };
}

const METHOD_ORDER: readonly Lowercase<HttpMethod>[] = [
  "get",
  "head",
  "post",
  "put",
  "patch",
  "delete"
];

function emitSchemaObject(
  node: SchemaNode,
  version: OpenApiVersion,
  namedSchemas: Map<string, Record<string, unknown>>,
  allowRef = true
): Record<string, unknown> {
  if (allowRef && node.kind === "object" && node.refName && !node.nullable) {
    if (!namedSchemas.has(node.refName)) {
      // Reserve slot before recursion
      namedSchemas.set(node.refName, {});
      namedSchemas.set(
        node.refName,
        emitSchemaObject(node, version, namedSchemas, false)
      );
    }
    const refObj: Record<string, unknown> = {
      $ref: `#/components/schemas/${node.refName}`
    };
    if (node.readOnly) refObj.readOnly = true;
    if (node.writeOnly) refObj.writeOnly = true;
    return refObj;
  }

  const applyMeta = (base: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...base };
    if (node.description) out.description = node.description;
    if (node.readOnly) out.readOnly = true;
    if (node.writeOnly) out.writeOnly = true;

    if (!node.nullable) return out;

    if (version === "3.0.3") {
      if ("$ref" in out) {
        return {
          allOf: [{ $ref: out.$ref }],
          nullable: true,
          ...(node.description ? { description: node.description } : {})
        };
      }
      out.nullable = true;
      if (Array.isArray(out.enum) && !out.enum.includes(null)) {
        out.enum = [...out.enum, null];
      }
      return out;
    }

    // OpenAPI 3.1.0 (JSON Schema 2020-12)
    if (typeof out.type === "string") {
      out.type = [out.type, "null"];
      if (Array.isArray(out.enum) && !out.enum.includes(null)) {
        out.enum = [...out.enum, null];
      }
      if ("const" in out && out.const !== null) {
        const val = out.const;
        delete out.const;
        out.enum = [val, null];
      }
      return out;
    }
    if (Array.isArray(out.oneOf)) {
      out.oneOf = [...(out.oneOf as unknown[]), { type: "null" }];
      return out;
    }
    return {
      oneOf: [out, { type: "null" }]
    };
  };

  switch (node.kind) {
    case "string": {
      const base: Record<string, unknown> = { type: "string" };
      if (node.format) base.format = node.format;
      if (node.minLength !== undefined) base.minLength = node.minLength;
      if (node.maxLength !== undefined) base.maxLength = node.maxLength;
      if (node.pattern !== undefined) base.pattern = node.pattern;
      return applyMeta(base);
    }
    case "number":
    case "integer": {
      const base: Record<string, unknown> = { type: node.kind };
      if (node.minimum !== undefined) base.minimum = node.minimum;
      if (node.maximum !== undefined) base.maximum = node.maximum;
      return applyMeta(base);
    }
    case "boolean":
      return applyMeta({ type: "boolean" });
    case "literal": {
      const primType =
        typeof node.value === "string"
          ? "string"
          : typeof node.value === "number"
            ? "number"
            : "boolean";
      if (version === "3.0.3") {
        return applyMeta({ type: primType, enum: [node.value] });
      }
      return applyMeta({ type: primType, const: node.value });
    }
    case "enum":
      return applyMeta({ type: "string", enum: [...node.values] });
    case "array": {
      const base: Record<string, unknown> = {
        type: "array",
        items: emitSchemaObject(node.items, version, namedSchemas, true)
      };
      if (node.minItems !== undefined) base.minItems = node.minItems;
      if (node.maxItems !== undefined) base.maxItems = node.maxItems;
      return applyMeta(base);
    }
    case "record":
      return applyMeta({
        type: "object",
        additionalProperties: emitSchemaObject(
          node.valueSchema,
          version,
          namedSchemas,
          true
        )
      });
    case "object": {
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const key of Object.keys(node.properties).sort()) {
        const prop = node.properties[key]!;
        properties[key] = emitSchemaObject(prop, version, namedSchemas, true);
        if (!prop.optional) {
          required.push(key);
        }
      }
      const base: Record<string, unknown> = {
        type: "object",
        properties,
        additionalProperties: node.additionalProperties ?? false
      };
      if (required.length > 0) {
        base.required = required;
      }
      return applyMeta(base);
    }
    case "union": {
      const variants = node.variants.map((v) =>
        emitSchemaObject(v, version, namedSchemas, true)
      );
      const base: Record<string, unknown> = { oneOf: variants };
      if (node.discriminator) {
        base.discriminator = { propertyName: node.discriminator };
      }
      return applyMeta(base);
    }
  }
}

function emitParameters(
  paramsObj: ObjectSchemaNode | undefined,
  location: "path" | "query" | "header",
  version: OpenApiVersion,
  namedSchemas: Map<string, Record<string, unknown>>
): OpenApiParameterObject[] {
  if (!paramsObj) return [];
  const out: OpenApiParameterObject[] = [];
  for (const name of Object.keys(paramsObj.properties).sort()) {
    const prop = paramsObj.properties[name]!;
    out.push({
      name,
      in: location,
      required: location === "path" ? true : !prop.optional,
      ...(prop.description ? { description: prop.description } : {}),
      schema: emitSchemaObject(prop, version, namedSchemas, true)
    });
  }
  return out;
}

function emitOperation(
  route: RouteDefinition,
  version: OpenApiVersion,
  namedSchemas: Map<string, Record<string, unknown>>
): { op: OpenApiOperationObject; usesBearer: boolean } {
  const parameters: OpenApiParameterObject[] = [
    ...emitParameters(route.params?.path, "path", version, namedSchemas),
    ...emitParameters(route.params?.query, "query", version, namedSchemas),
    ...emitParameters(route.params?.headers, "header", version, namedSchemas)
  ];

  let requestBody: OpenApiRequestBodyObject | undefined;
  if (route.requestBody) {
    const mediaType = route.requestBody.contentType ?? "application/json";
    requestBody = {
      ...(route.requestBody.description
        ? { description: route.requestBody.description }
        : {}),
      required: route.requestBody.required ?? true,
      content: {
        [mediaType]: {
          schema: emitSchemaObject(
            route.requestBody.schema,
            version,
            namedSchemas,
            true
          )
        }
      }
    };
  }

  const responses: Record<string, OpenApiResponseObject> = {};
  const sortedStatuses = Object.keys(route.responses)
    .map(Number)
    .sort((a, b) => a - b);
  for (const status of sortedStatuses) {
    const spec = route.responses[status]!;
    if (spec.schema) {
      const mediaType = spec.contentType ?? "application/json";
      responses[String(status)] = {
        description: spec.description,
        content: {
          [mediaType]: {
            schema: emitSchemaObject(spec.schema, version, namedSchemas, true)
          }
        }
      };
    } else {
      responses[String(status)] = {
        description: spec.description
      };
    }
  }

  const usesBearer = route.auth === "bearer";
  const op: OpenApiOperationObject = {
    operationId: route.operationId,
    summary: route.summary,
    ...(route.description ? { description: route.description } : {}),
    ...(route.tags && route.tags.length > 0 ? { tags: [...route.tags] } : {}),
    ...(usesBearer ? { security: [{ bearerAuth: [] }] } : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    responses,
    ...(route.pagination ? { "x-vui-pagination": route.pagination } : {})
  };
  return { op, usesBearer };
}

export function emitOpenApiDocument(
  spec: ApiContractSpec,
  options: { readonly version?: OpenApiVersion } = {}
): OpenApiDocument {
  const version: OpenApiVersion = options.version ?? "3.1.0";
  const namedSchemas = new Map<string, Record<string, unknown>>();
  const rawPaths = new Map<string, Map<Lowercase<HttpMethod>, OpenApiOperationObject>>();
  const seenOperationIds = new Set<string>();
  let anyBearer = false;

  for (const controller of spec.controllers) {
    for (const route of controller.routes) {
      if (seenOperationIds.has(route.operationId)) {
        throw new Error(`Duplicate OpenAPI operationId: ${route.operationId}`);
      }
      seenOperationIds.add(route.operationId);

      const methodKey = route.method.toLowerCase() as Lowercase<HttpMethod>;
      let pathMethods = rawPaths.get(route.path);
      if (!pathMethods) {
        pathMethods = new Map();
        rawPaths.set(route.path, pathMethods);
      }
      if (pathMethods.has(methodKey)) {
        throw new Error(`Duplicate route method ${route.method} on ${route.path}`);
      }
      const { op, usesBearer } = emitOperation(route, version, namedSchemas);
      if (usesBearer) anyBearer = true;
      pathMethods.set(methodKey, op);
    }
  }

  const sortedPaths: Record<string, OpenApiPathItemObject> = {};
  for (const pathKey of [...rawPaths.keys()].sort()) {
    const methods = rawPaths.get(pathKey)!;
    const item: OpenApiPathItemObject = {};
    for (const methodKey of METHOD_ORDER) {
      const op = methods.get(methodKey);
      if (op) {
        item[methodKey] = op;
      }
    }
    sortedPaths[pathKey] = item;
  }

  const sortedSchemas: Record<string, Record<string, unknown>> = {};
  for (const name of [...namedSchemas.keys()].sort()) {
    sortedSchemas[name] = namedSchemas.get(name)!;
  }

  return {
    openapi: version,
    ...(version === "3.1.0"
      ? { jsonSchemaDialect: "https://spec.openapis.org/oas/3.1/dialect/base" }
      : {}),
    info: {
      title: spec.info.title,
      version: spec.info.version,
      ...(spec.info.description ? { description: spec.info.description } : {})
    },
    ...(spec.servers && spec.servers.length > 0 ? { servers: spec.servers } : {}),
    paths: sortedPaths,
    components: {
      schemas: sortedSchemas,
      ...(anyBearer
        ? {
            securitySchemes: {
              bearerAuth: {
                type: "http",
                scheme: "bearer",
                bearerFormat: "BearerToken"
              }
            }
          }
        : {})
    }
  };
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = canonicalizeValue(v);
      }
    }
    return out;
  }
  return value;
}

export function serializeOpenApiDocument(doc: OpenApiDocument): string {
  return JSON.stringify(canonicalizeValue(doc), null, 2) + "\n";
}

// Pure RFC 6234 SHA-256 (zero external or platform-specific dependencies)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

export function computeContractDigest(doc: OpenApiDocument): string {
  return `sha256:${sha256Hex(serializeOpenApiDocument(doc))}`;
}

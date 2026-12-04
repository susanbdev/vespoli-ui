import openapiTS, { astToString } from "openapi-typescript";
import { computeContractDigest, type OpenApiDocument, type OpenApiOperationObject } from "./openapi.ts";

export class UnsupportedContractFeatureError extends Error {
  readonly pointer: string;

  constructor(message: string, pointer: string) {
    super(`Unsupported OpenAPI feature at ${pointer}: ${message}`);
    this.name = "UnsupportedContractFeatureError";
    this.pointer = pointer;
  }
}

type TypeEmissionMode = "default" | "request" | "response";

function quoteProp(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

function formatLiteral(val: unknown, pointer: string): string {
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return JSON.stringify(val);
  }
  if (val === null) {
    return "null";
  }
  throw new UnsupportedContractFeatureError(
    `Non-primitive enum/const literal (${typeof val})`,
    pointer
  );
}

function emitSchemaType(
  schema: Record<string, unknown>,
  mode: TypeEmissionMode,
  pointer: string,
  indent: string
): string {
  if ("$ref" in schema && typeof schema.$ref === "string") {
    const ref = schema.$ref;
    const prefix = "#/components/schemas/";
    if (!ref.startsWith(prefix)) {
      throw new UnsupportedContractFeatureError(
        `External or non-component $ref "${ref}" is prohibited without explicit bundling`,
        pointer
      );
    }
    const name = ref.slice(prefix.length);
    const refExpr =
      mode === "request"
        ? `components["requestSchemas"][${JSON.stringify(name)}]`
        : mode === "response"
          ? `components["responseSchemas"][${JSON.stringify(name)}]`
          : `components["schemas"][${JSON.stringify(name)}]`;
    return schema.nullable === true ? `(${refExpr} | null)` : refExpr;
  }

  let nullable = schema.nullable === true;
  let primaryType: string | undefined;

  if (typeof schema.type === "string") {
    primaryType = schema.type;
  } else if (Array.isArray(schema.type)) {
    const nonNull = schema.type.filter((t) => t !== "null");
    if (schema.type.includes("null")) {
      nullable = true;
    }
    if (nonNull.length === 1 && typeof nonNull[0] === "string") {
      primaryType = nonNull[0];
    } else if (nonNull.length === 0 && nullable) {
      return "null";
    } else {
      throw new UnsupportedContractFeatureError(
        `Multi-primitive type array [${schema.type.join(", ")}] requires explicit oneOf`,
        pointer
      );
    }
  }

  const wrapNull = (expr: string): string => {
    if (!nullable || expr === "null") return expr;
    return expr.includes(" | ") ? `(${expr}) | null` : `${expr} | null`;
  };

  if ("const" in schema) {
    return wrapNull(formatLiteral(schema.const, `${pointer}/const`));
  }

  if (Array.isArray(schema.enum)) {
    if (schema.enum.length === 0) {
      throw new UnsupportedContractFeatureError("Empty enum array", `${pointer}/enum`);
    }
    const members = schema.enum
      .filter((v) => v !== null)
      .map((v, idx) => formatLiteral(v, `${pointer}/enum/${idx}`));
    if (schema.enum.includes(null)) {
      nullable = true;
    }
    const union = members.length > 0 ? members.join(" | ") : "null";
    return wrapNull(union);
  }

  if (Array.isArray(schema.allOf)) {
    if (schema.allOf.length === 0) {
      throw new UnsupportedContractFeatureError("Empty allOf array", `${pointer}/allOf`);
    }
    const parts = schema.allOf.map((sub, idx) =>
      emitSchemaType(
        sub as Record<string, unknown>,
        mode,
        `${pointer}/allOf/${idx}`,
        indent
      )
    );
    return wrapNull(parts.join(" & "));
  }

  const unionList = Array.isArray(schema.oneOf)
    ? schema.oneOf
    : Array.isArray(schema.anyOf)
      ? schema.anyOf
      : null;
  if (unionList) {
    if (unionList.length === 0) {
      throw new UnsupportedContractFeatureError("Empty oneOf/anyOf array", pointer);
    }
    const parts: string[] = [];
    for (let idx = 0; idx < unionList.length; idx += 1) {
      const item = unionList[idx] as Record<string, unknown>;
      if (item.type === "null") {
        nullable = true;
        continue;
      }
      parts.push(emitSchemaType(item, mode, `${pointer}/union/${idx}`, indent));
    }
    return wrapNull(parts.length > 0 ? parts.join(" | ") : "null");
  }

  if (primaryType === "string") return wrapNull("string");
  if (primaryType === "number" || primaryType === "integer") return wrapNull("number");
  if (primaryType === "boolean") return wrapNull("boolean");
  if (primaryType === "null") return "null";

  if (primaryType === "array") {
    if (!schema.items || typeof schema.items !== "object") {
      throw new UnsupportedContractFeatureError(
        "Array schema is missing typed items definition",
        `${pointer}/items`
      );
    }
    const itemType = emitSchemaType(
      schema.items as Record<string, unknown>,
      mode,
      `${pointer}/items`,
      indent
    );
    return wrapNull(`readonly (${itemType})[]`);
  }

  if (primaryType === "object") {
    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const propKeys = Object.keys(props);
    const reqSet = new Set<string>(
      Array.isArray(schema.required) ? (schema.required as string[]) : []
    );
    const addl = schema.additionalProperties;

    if (propKeys.length === 0 && addl && typeof addl === "object") {
      const valType = emitSchemaType(
        addl as Record<string, unknown>,
        mode,
        `${pointer}/additionalProperties`,
        indent
      );
      return wrapNull(`Readonly<Record<string, ${valType}>>`);
    }

    if (propKeys.length === 0 && addl === true) {
      throw new UnsupportedContractFeatureError(
        "Untyped open object (additionalProperties: true without schema) would degrade type safety",
        pointer
      );
    }

    const nextIndent = `${indent}  `;
    const lines: string[] = [];
    for (const key of propKeys.sort()) {
      const propSchema = props[key]!;
      const isReadOnly = propSchema.readOnly === true;
      const isWriteOnly = propSchema.writeOnly === true;
      if (mode === "request" && isReadOnly) continue;
      if (mode === "response" && isWriteOnly) continue;

      const optionalMark = reqSet.has(key) ? "" : "?";
      const roPrefix = isReadOnly || mode === "response" ? "readonly " : "";
      const propType = emitSchemaType(
        propSchema,
        mode,
        `${pointer}/properties/${key}`,
        nextIndent
      );
      lines.push(`${nextIndent}${roPrefix}${quoteProp(key)}${optionalMark}: ${propType};`);
    }

    if (lines.length === 0) {
      return wrapNull("Record<string, never>");
    }
    return wrapNull(`{\n${lines.join("\n")}\n${indent}}`);
  }

  throw new UnsupportedContractFeatureError(
    "Schema lacks an explicit type, $ref, enum, const, allOf, oneOf, or anyOf",
    pointer
  );
}

const SUPPORTED_JSON_MEDIA = new Set([
  "application/json",
  "application/problem+json"
]);

function emitOperationType(
  op: OpenApiOperationObject,
  pointer: string,
  indent: string
): string {
  const pathParams: string[] = [];
  const queryParams: string[] = [];
  const headerParams: string[] = [];

  for (const param of op.parameters ?? []) {
    const pType = emitSchemaType(
      param.schema,
      "request",
      `${pointer}/parameters/${param.name}`,
      `${indent}      `
    );
    const opt = param.required ? "" : "?";
    const entry = `${indent}      readonly ${quoteProp(param.name)}${opt}: ${pType};`;
    if (param.in === "path") pathParams.push(entry);
    else if (param.in === "query") queryParams.push(entry);
    else if (param.in === "header") headerParams.push(entry);
  }

  const formatParamBlock = (entries: string[], optionalWhole: boolean): string => {
    if (entries.length === 0) return "never";
    const block = `{\n${entries.join("\n")}\n${indent}    }`;
    return optionalWhole ? `${block}` : block;
  };

  let reqBodyType = "never";
  if (op.requestBody) {
    const contentEntries = Object.entries(op.requestBody.content);
    if (contentEntries.length === 0) {
      throw new UnsupportedContractFeatureError("Empty requestBody content", `${pointer}/requestBody`);
    }
    const mediaLines: string[] = [];
    for (const [media, mediaObj] of contentEntries) {
      if (!SUPPORTED_JSON_MEDIA.has(media) && media !== "text/plain") {
        throw new UnsupportedContractFeatureError(
          `Unsupported request media type "${media}"`,
          `${pointer}/requestBody/content/${media}`
        );
      }
      if (!mediaObj.schema) {
        throw new UnsupportedContractFeatureError(
          `Missing schema for request media type "${media}"`,
          `${pointer}/requestBody/content/${media}`
        );
      }
      const bodyTs =
        media === "text/plain"
          ? "string"
          : emitSchemaType(
              mediaObj.schema,
              "request",
              `${pointer}/requestBody/content/${media}/schema`,
              `${indent}        `
            );
      mediaLines.push(`${indent}        readonly ${JSON.stringify(media)}: ${bodyTs};`);
    }
    const contentBlock = `{\n${mediaLines.join("\n")}\n${indent}      }`;
    reqBodyType = op.requestBody.required
      ? `{\n${indent}      readonly content: ${contentBlock};\n${indent}    }`
      : `{\n${indent}      readonly content?: ${contentBlock};\n${indent}    }`;
  }

  const responseLines: string[] = [];
  for (const status of Object.keys(op.responses).sort()) {
    const resp = op.responses[status]!;
    if (!resp.content || Object.keys(resp.content).length === 0) {
      responseLines.push(
        `${indent}      readonly ${quoteProp(status)}: { readonly content?: never };`
      );
      continue;
    }
    const mediaLines: string[] = [];
    for (const [media, mediaObj] of Object.entries(resp.content)) {
      if (!SUPPORTED_JSON_MEDIA.has(media) && media !== "text/plain") {
        throw new UnsupportedContractFeatureError(
          `Unsupported response media type "${media}"`,
          `${pointer}/responses/${status}/content/${media}`
        );
      }
      if (!mediaObj.schema) {
        throw new UnsupportedContractFeatureError(
          `Missing schema for response media type "${media}"`,
          `${pointer}/responses/${status}/content/${media}`
        );
      }
      const respTs =
        media === "text/plain"
          ? "string"
          : emitSchemaType(
              mediaObj.schema,
              "response",
              `${pointer}/responses/${status}/content/${media}/schema`,
              `${indent}          `
            );
      mediaLines.push(`${indent}          readonly ${JSON.stringify(media)}: ${respTs};`);
    }
    responseLines.push(
      `${indent}      readonly ${quoteProp(status)}: {\n${indent}        readonly content: {\n${mediaLines.join("\n")}\n${indent}        };\n${indent}      };`
    );
  }

  return [
    "{",
    `${indent}    readonly parameters: {`,
    `${indent}      readonly path: ${formatParamBlock(pathParams, false)};`,
    `${indent}      readonly query?: ${formatParamBlock(queryParams, true)};`,
    `${indent}      readonly header?: ${formatParamBlock(headerParams, true)};`,
    `${indent}    };`,
    `${indent}    readonly requestBody: ${reqBodyType};`,
    `${indent}    readonly responses: {`,
    responseLines.join("\n"),
    `${indent}    };`,
    `${indent}  }`
  ].join("\n");
}

export function generateTypeScriptBindings(doc: OpenApiDocument): string {
  const digest = computeContractDigest(doc);
  const out: string[] = [
    "// Generated deterministically by @vespoli/contracts/codegen -- DO NOT EDIT.",
    `// OpenAPI: ${doc.openapi} | Title: ${doc.info.title} (${doc.info.version}) | Digest: ${digest}`,
    ""
  ];

  const schemaNames = Object.keys(doc.components.schemas).sort();
  const defaultSchemas: string[] = [];
  const requestSchemas: string[] = [];
  const responseSchemas: string[] = [];

  for (const name of schemaNames) {
    const schema = doc.components.schemas[name]!;
    defaultSchemas.push(
      `    readonly ${quoteProp(name)}: ${emitSchemaType(schema, "default", `#/components/schemas/${name}`, "    ")};`
    );
    requestSchemas.push(
      `    readonly ${quoteProp(name)}: ${emitSchemaType(schema, "request", `#/components/schemas/${name}`, "    ")};`
    );
    responseSchemas.push(
      `    readonly ${quoteProp(name)}: ${emitSchemaType(schema, "response", `#/components/schemas/${name}`, "    ")};`
    );
  }

  out.push("export interface components {");
  out.push(
    defaultSchemas.length > 0
      ? `  readonly schemas: {\n${defaultSchemas.join("\n")}\n  };`
      : "  readonly schemas: Record<string, never>;"
  );
  out.push(
    requestSchemas.length > 0
      ? `  readonly requestSchemas: {\n${requestSchemas.join("\n")}\n  };`
      : "  readonly requestSchemas: Record<string, never>;"
  );
  out.push(
    responseSchemas.length > 0
      ? `  readonly responseSchemas: {\n${responseSchemas.join("\n")}\n  };`
      : "  readonly responseSchemas: Record<string, never>;"
  );
  out.push("}");
  out.push("");

  const operationsLines: string[] = [];
  const pathsLines: string[] = [];

  for (const pathKey of Object.keys(doc.paths).sort()) {
    const pathItem = doc.paths[pathKey]!;
    const methodLines: string[] = [];
    for (const methodKey of Object.keys(pathItem).sort() as Array<keyof typeof pathItem>) {
      const op = pathItem[methodKey];
      if (!op) continue;
      const opBlock = emitOperationType(
        op,
        `#/paths/${pathKey}/${String(methodKey)}`,
        "  "
      );
      operationsLines.push(`  readonly ${quoteProp(op.operationId)}: ${opBlock};`);
      methodLines.push(
        `    readonly ${quoteProp(String(methodKey))}: operations[${JSON.stringify(op.operationId)}];`
      );
    }
    pathsLines.push(`  readonly ${JSON.stringify(pathKey)}: {\n${methodLines.join("\n")}\n  };`);
  }

  out.push("export interface operations {");
  if (operationsLines.length > 0) {
    out.push(operationsLines.join("\n"));
  }
  out.push("}");
  out.push("");

  out.push("export interface paths {");
  if (pathsLines.length > 0) {
    out.push(pathsLines.join("\n"));
  }
  out.push("}");
  out.push("");
  out.push(`export const CONTRACT_DIGEST = ${JSON.stringify(digest)} as const;`);
  out.push("");

  return out.join("\n");
}

export async function verifyWithOpenApiTypescript(
  doc: OpenApiDocument
): Promise<{ readonly verified: true; readonly astNodeCount: number; readonly outputPreviewLength: number }> {
  const ast = await openapiTS(doc as unknown as Parameters<typeof openapiTS>[0]);
  const printed = astToString(ast);
  if (!printed.includes("paths")) {
    throw new Error("openapi-typescript failed to emit a paths interface");
  }
  return {
    verified: true,
    astNodeCount: ast.length,
    outputPreviewLength: printed.length
  };
}

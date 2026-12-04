export {
  defineController,
  defineRoute,
  s,
  toEndpointContract
} from "./schema.ts";
export type {
  ArraySchemaNode,
  BaseSchemaMeta,
  BooleanSchemaNode,
  ControllerDefinition,
  EndpointContract,
  EnumSchemaNode,
  HttpMethod,
  InferRouteError,
  InferRouteInput,
  InferRouteOutput,
  InferSchema,
  LiteralSchemaNode,
  NumberSchemaNode,
  ObjectSchemaNode,
  PrimitiveSchemaType,
  RecordSchemaNode,
  RouteDefinition,
  RouteRequestBodySpec,
  RouteResponseSpec,
  SchemaNode,
  StringSchemaNode,
  UnionSchemaNode
} from "./schema.ts";

export {
  computeContractDigest,
  emitOpenApiDocument,
  serializeOpenApiDocument,
  sha256Hex
} from "./openapi.ts";
export type {
  ApiContractSpec,
  OpenApiDocument,
  OpenApiInfo,
  OpenApiMediaTypeObject,
  OpenApiOperationObject,
  OpenApiParameterObject,
  OpenApiPathItemObject,
  OpenApiRequestBodyObject,
  OpenApiResponseObject,
  OpenApiVersion
} from "./openapi.ts";

export {
  MissingPrecompiledValidatorError,
  SUPPORTED_STRING_FORMATS,
  SchemaValidationError,
  UnsupportedSchemaConstructError,
  applyDirectionToJsonSchema,
  assertSupportedJsonSchema,
  canonicalizeSchemaJson,
  computeValidatorKey,
  createSchemaValidator,
  getSharedValidator,
  registerPrecompiledValidators,
  schemaNodeToJsonSchema
} from "./validator.ts";
export type {
  CreateSchemaValidatorOptions,
  PrecompiledValidateFn,
  PrecompiledValidatorRegistry,
  RawValidationOptions,
  RawValidatorError,
  SchemaValidator,
  SupportedStringFormat,
  ValidationDirection,
  ValidationIssue,
  ValidationResult
} from "./validator.ts";

export const CONTRACTS_SCHEMA_VERSION = 1 as const;

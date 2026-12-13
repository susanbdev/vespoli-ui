export type PrimitiveSchemaType = "string" | "number" | "integer" | "boolean";

export interface BaseSchemaMeta {
  readonly description?: string;
  readonly nullable?: boolean;
  readonly optional?: boolean;
  readonly readOnly?: boolean;
  readonly writeOnly?: boolean;
}

export interface StringSchemaNode extends BaseSchemaMeta {
  readonly kind: "string";
  readonly format?: "date-time" | "date" | "email" | "uri" | "uuid";
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
}

export interface NumberSchemaNode extends BaseSchemaMeta {
  readonly kind: "number" | "integer";
  readonly minimum?: number;
  readonly maximum?: number;
}

export interface BooleanSchemaNode extends BaseSchemaMeta {
  readonly kind: "boolean";
}

export interface LiteralSchemaNode<T extends string | number | boolean = string | number | boolean>
  extends BaseSchemaMeta {
  readonly kind: "literal";
  readonly value: T;
}

export interface EnumSchemaNode<T extends readonly [string, ...string[]] = readonly [string, ...string[]]>
  extends BaseSchemaMeta {
  readonly kind: "enum";
  readonly values: T;
}

export interface ArraySchemaNode<TItem extends SchemaNode = SchemaNode> extends BaseSchemaMeta {
  readonly kind: "array";
  readonly items: TItem;
  readonly minItems?: number;
  readonly maxItems?: number;
}

export interface ObjectSchemaNode<
  TProps extends Record<string, SchemaNode> = Record<string, SchemaNode>
> extends BaseSchemaMeta {
  readonly kind: "object";
  readonly refName?: string;
  readonly properties: TProps;
  readonly additionalProperties?: boolean;
}

export interface RecordSchemaNode<TVal extends SchemaNode = SchemaNode> extends BaseSchemaMeta {
  readonly kind: "record";
  readonly valueSchema: TVal;
}

export interface UnionSchemaNode<
  TVariants extends readonly [SchemaNode, ...SchemaNode[]] = readonly [SchemaNode, ...SchemaNode[]]
> extends BaseSchemaMeta {
  readonly kind: "union";
  readonly variants: TVariants;
  readonly discriminator?: string;
}

export type SchemaNode =
  | StringSchemaNode
  | NumberSchemaNode
  | BooleanSchemaNode
  | LiteralSchemaNode
  | EnumSchemaNode
  | ArraySchemaNode
  | ObjectSchemaNode
  | RecordSchemaNode
  | UnionSchemaNode;

type ApplyNullable<T, S extends BaseSchemaMeta> = S["nullable"] extends true ? T | null : T;

type OptionalPropertyKeys<TProps extends Record<string, SchemaNode>> = {
  [K in keyof TProps]: TProps[K]["optional"] extends true ? K : never;
}[keyof TProps];

type RequiredPropertyKeys<TProps extends Record<string, SchemaNode>> = Exclude<
  keyof TProps,
  OptionalPropertyKeys<TProps>
>;

type ReadOnlyKeys<TProps extends Record<string, SchemaNode>> = {
  [K in keyof TProps]: TProps[K]["readOnly"] extends true ? K : never;
}[keyof TProps];

type WriteOnlyKeys<TProps extends Record<string, SchemaNode>> = {
  [K in keyof TProps]: TProps[K]["writeOnly"] extends true ? K : never;
}[keyof TProps];

type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type InferSchema<S extends SchemaNode, Mode extends "default" | "request" | "response" = "default"> =
  SchemaNode extends S
    ? unknown
    : S extends StringSchemaNode
      ? ApplyNullable<string, S>
    : S extends NumberSchemaNode
      ? ApplyNullable<number, S>
      : S extends BooleanSchemaNode
        ? ApplyNullable<boolean, S>
        : S extends LiteralSchemaNode<infer L>
          ? ApplyNullable<L, S>
          : S extends EnumSchemaNode<infer E>
            ? ApplyNullable<E[number], S>
            : S extends ArraySchemaNode<infer Item>
              ? ApplyNullable<Array<InferSchema<Item, Mode>>, S>
              : S extends RecordSchemaNode<infer Val>
                ? ApplyNullable<Record<string, InferSchema<Val, Mode>>, S>
                : S extends UnionSchemaNode<infer Variants>
                  ? ApplyNullable<InferSchema<Variants[number], Mode>, S>
                  : S extends ObjectSchemaNode<infer Props>
                    ? ApplyNullable<InferObjectProps<Props, Mode>, S>
                    : never;

type AllowedModeKeys<
  TProps extends Record<string, SchemaNode>,
  Mode extends "default" | "request" | "response"
> = Mode extends "request"
  ? Exclude<keyof TProps, ReadOnlyKeys<TProps>>
  : Mode extends "response"
    ? Exclude<keyof TProps, WriteOnlyKeys<TProps>>
    : keyof TProps;

type InferObjectProps<
  TProps extends Record<string, SchemaNode>,
  Mode extends "default" | "request" | "response"
> = Simplify<
  {
    [K in Extract<
      AllowedModeKeys<TProps, Mode>,
      Exclude<RequiredPropertyKeys<TProps>, ReadOnlyKeys<TProps>>
    >]: InferSchema<TProps[K], Mode>;
  } & {
    readonly [K in Extract<
      AllowedModeKeys<TProps, Mode>,
      Extract<RequiredPropertyKeys<TProps>, ReadOnlyKeys<TProps>>
    >]: InferSchema<TProps[K], Mode>;
  } & {
    [K in Extract<
      AllowedModeKeys<TProps, Mode>,
      Exclude<OptionalPropertyKeys<TProps>, ReadOnlyKeys<TProps>>
    >]?: InferSchema<TProps[K], Mode>;
  } & {
    readonly [K in Extract<
      AllowedModeKeys<TProps, Mode>,
      Extract<OptionalPropertyKeys<TProps>, ReadOnlyKeys<TProps>>
    >]?: InferSchema<TProps[K], Mode>;
  }
>;

function cloneWithMeta<S extends SchemaNode, M extends Partial<BaseSchemaMeta>>(
  node: S,
  meta: M
): S & M {
  return { ...node, ...meta };
}

export const s = {
  string(opts: Omit<StringSchemaNode, "kind"> = {}): StringSchemaNode {
    return { kind: "string", ...opts };
  },
  number(opts: Omit<NumberSchemaNode, "kind"> = {}): NumberSchemaNode {
    return { kind: "number", ...opts };
  },
  integer(opts: Omit<NumberSchemaNode, "kind"> = {}): NumberSchemaNode {
    return { kind: "integer", ...opts };
  },
  boolean(opts: Omit<BooleanSchemaNode, "kind"> = {}): BooleanSchemaNode {
    return { kind: "boolean", ...opts };
  },
  literal<const T extends string | number | boolean>(
    value: T,
    opts: BaseSchemaMeta = {}
  ): LiteralSchemaNode<T> {
    return { kind: "literal", value, ...opts };
  },
  enum<const T extends readonly [string, ...string[]]>(
    values: T,
    opts: BaseSchemaMeta = {}
  ): EnumSchemaNode<T> {
    return { kind: "enum", values, ...opts };
  },
  array<TItem extends SchemaNode>(
    items: TItem,
    opts: Omit<ArraySchemaNode<TItem>, "kind" | "items"> = {}
  ): ArraySchemaNode<TItem> {
    return { kind: "array", items, ...opts };
  },
  object<TProps extends Record<string, SchemaNode>>(
    properties: TProps,
    opts: Omit<ObjectSchemaNode<TProps>, "kind" | "properties"> = {}
  ): ObjectSchemaNode<TProps> {
    return {
      kind: "object",
      additionalProperties: opts.additionalProperties ?? false,
      ...opts,
      properties
    };
  },
  record<TVal extends SchemaNode>(
    valueSchema: TVal,
    opts: BaseSchemaMeta = {}
  ): RecordSchemaNode<TVal> {
    return { kind: "record", valueSchema, ...opts };
  },
  union<const TVariants extends readonly [SchemaNode, ...SchemaNode[]]>(
    variants: TVariants,
    opts: Omit<UnionSchemaNode<TVariants>, "kind" | "variants"> = {}
  ): UnionSchemaNode<TVariants> {
    return { kind: "union", variants, ...opts };
  },
  nullable<S extends SchemaNode>(schema: S): S & { readonly nullable: true } {
    return cloneWithMeta(schema, { nullable: true as const });
  },
  optional<S extends SchemaNode>(schema: S): S & { readonly optional: true } {
    return cloneWithMeta(schema, { optional: true as const });
  },
  readOnly<S extends SchemaNode>(schema: S): S & { readonly readOnly: true } {
    return cloneWithMeta(schema, { readOnly: true as const });
  },
  writeOnly<S extends SchemaNode>(schema: S): S & { readonly writeOnly: true } {
    return cloneWithMeta(schema, { writeOnly: true as const });
  }
} as const;

export type HttpMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RouteResponseSpec<TSchema extends SchemaNode | undefined = SchemaNode | undefined> {
  readonly description: string;
  readonly contentType?: string;
  readonly schema?: TSchema;
}

export interface RouteRequestBodySpec<TSchema extends SchemaNode = SchemaNode> {
  readonly description?: string;
  readonly contentType?: string;
  readonly required?: boolean;
  readonly schema: TSchema;
}

export interface RouteDefinition<
  TMethod extends HttpMethod = HttpMethod,
  TPath extends string = string,
  TPathParams extends ObjectSchemaNode | undefined = ObjectSchemaNode | undefined,
  TQueryParams extends ObjectSchemaNode | undefined = ObjectSchemaNode | undefined,
  THeaders extends ObjectSchemaNode | undefined = ObjectSchemaNode | undefined,
  TBody extends RouteRequestBodySpec | undefined = RouteRequestBodySpec | undefined,
  TResponses extends Record<number, RouteResponseSpec> = Record<number, RouteResponseSpec>
> {
  readonly operationId: string;
  readonly method: TMethod;
  readonly path: TPath;
  readonly summary: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly auth?: "none" | "bearer";
  readonly params?: {
    readonly path?: TPathParams;
    readonly query?: TQueryParams;
    readonly headers?: THeaders;
  };
  readonly requestBody?: TBody;
  readonly responses: TResponses;
  readonly pagination?: {
    readonly style: "cursor" | "offset";
  };
}

export interface ControllerDefinition<
  TRoutes extends readonly RouteDefinition[] = readonly RouteDefinition[]
> {
  readonly name: string;
  readonly basePath?: string;
  readonly tag: string;
  readonly routes: TRoutes;
}

export function defineRoute<
  const TMethod extends HttpMethod,
  const TPath extends string,
  TPathParams extends ObjectSchemaNode | undefined = undefined,
  TQueryParams extends ObjectSchemaNode | undefined = undefined,
  THeaders extends ObjectSchemaNode | undefined = undefined,
  TBody extends RouteRequestBodySpec | undefined = undefined,
  TResponses extends Record<number, RouteResponseSpec> = Record<number, RouteResponseSpec>
>(
  route: RouteDefinition<TMethod, TPath, TPathParams, TQueryParams, THeaders, TBody, TResponses>
): RouteDefinition<TMethod, TPath, TPathParams, TQueryParams, THeaders, TBody, TResponses> {
  return route;
}

export function defineController<const TRoutes extends readonly RouteDefinition[]>(
  controller: ControllerDefinition<TRoutes>
): ControllerDefinition<TRoutes> {
  const prefix = controller.basePath ? controller.basePath.replace(/\/+$/, "") : "";
  const normalizedRoutes = controller.routes.map((route) => {
    const fullPath = prefix
      ? `${prefix}${route.path.startsWith("/") ? route.path : `/${route.path}`}`
      : route.path;
    const tags = route.tags && route.tags.length > 0 ? route.tags : [controller.tag];
    return {
      ...route,
      path: fullPath,
      tags
    };
  }) as unknown as TRoutes;
  return {
    ...controller,
    routes: normalizedRoutes
  };
}

type ExtractSuccessStatuses<TResponses extends Record<number, RouteResponseSpec>> = Extract<
  keyof TResponses,
  200 | 201 | 202 | 204
>;

type ExtractErrorStatuses<TResponses extends Record<number, RouteResponseSpec>> = Exclude<
  Extract<keyof TResponses, number>,
  200 | 201 | 202 | 204
>;

type InferResponseUnion<
  TResponses extends Record<number, RouteResponseSpec>,
  TStatuses extends keyof TResponses & number,
  Mode extends "default" | "request" | "response"
> = [TStatuses] extends [never]
  ? void
  : {
      [Status in TStatuses]: TResponses[Status]["schema"] extends SchemaNode
        ? InferSchema<TResponses[Status]["schema"], Mode>
        : void;
    }[TStatuses];

export type InferRouteInput<R extends RouteDefinition> = Simplify<
  (R["params"] extends { path: infer P extends ObjectSchemaNode }
    ? { readonly path: InferSchema<P, "request"> }
    : { readonly path?: undefined }) &
    (R["params"] extends { query: infer Q extends ObjectSchemaNode }
      ? { readonly query?: InferSchema<Q, "request"> }
      : { readonly query?: Record<string, string | number | boolean | undefined> }) &
    (R["params"] extends { headers: infer H extends ObjectSchemaNode }
      ? { readonly headers?: InferSchema<H, "request"> }
      : { readonly headers?: Record<string, string | undefined> }) &
    (R["requestBody"] extends { schema: infer B extends SchemaNode; required?: infer Req }
      ? Req extends false
        ? { readonly body?: InferSchema<B, "request"> }
        : { readonly body: InferSchema<B, "request"> }
      : { readonly body?: undefined })
>;

export type InferRouteOutput<R extends RouteDefinition> = InferResponseUnion<
  R["responses"],
  ExtractSuccessStatuses<R["responses"]>,
  "response"
>;

export type InferRouteError<R extends RouteDefinition> = [
  ExtractErrorStatuses<R["responses"]>
] extends [never]
  ? unknown
  : InferResponseUnion<
      R["responses"],
      ExtractErrorStatuses<R["responses"]>,
      "response"
    >;

export interface EndpointContract<TInput = unknown, TOutput = unknown, TError = unknown> {
  readonly operationId: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly auth: "none" | "bearer";
  readonly requestSchema?: SchemaNode;
  readonly querySchema?: ObjectSchemaNode;
  readonly pathSchema?: ObjectSchemaNode;
  readonly responseSchemas: Readonly<Record<number, SchemaNode | undefined>>;
  readonly __types?: {
    readonly input: TInput;
    readonly output: TOutput;
    readonly error: TError;
  };
}

export function toEndpointContract<R extends RouteDefinition>(
  route: R
): EndpointContract<InferRouteInput<R>, InferRouteOutput<R>, InferRouteError<R>> {
  const responseSchemas: Record<number, SchemaNode | undefined> = {};
  for (const [statusKey, spec] of Object.entries(route.responses)) {
    responseSchemas[Number(statusKey)] = spec.schema;
  }
  return {
    operationId: route.operationId,
    method: route.method,
    path: route.path,
    auth: route.auth ?? "none",
    requestSchema: route.requestBody?.schema,
    querySchema: route.params?.query,
    pathSchema: route.params?.path,
    responseSchemas
  };
}

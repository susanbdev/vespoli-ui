import {
  infiniteQueryOptions,
  mutationOptions,
  queryOptions,
  type InfiniteData,
  type QueryClient,
  type QueryKey
} from "@tanstack/react-query";
import type {
  DataClient,
  EndpointDescriptor,
  RequestCallOptions
} from "./client.ts";

export function canonicalizeQueryKeyPart(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeQueryKeyPart);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const prop = (value as Record<string, unknown>)[key];
      if (prop !== undefined) {
        out[key] = canonicalizeQueryKeyPart(prop);
      }
    }
    return out;
  }
  return value;
}

export interface QueryKeyFactory<TNamespace extends string = string> {
  readonly all: readonly [TNamespace];
  lists(): readonly [TNamespace, "list"];
  list<TParams extends Record<string, unknown> | undefined = undefined>(
    params?: TParams
  ): readonly [TNamespace, "list", unknown];
  details(): readonly [TNamespace, "detail"];
  detail(id: string | number): readonly [TNamespace, "detail", string];
  infinite<TParams extends Record<string, unknown> | undefined = undefined>(
    params?: TParams
  ): readonly [TNamespace, "infinite", unknown];
}

export function createQueryKeys<const TNamespace extends string>(
  namespace: TNamespace
): QueryKeyFactory<TNamespace> {
  return {
    all: [namespace] as const,
    lists: () => [namespace, "list"] as const,
    list: (params) =>
      [namespace, "list", canonicalizeQueryKeyPart(params ?? {})] as const,
    details: () => [namespace, "detail"] as const,
    detail: (id) => [namespace, "detail", String(id)] as const,
    infinite: (params) =>
      [namespace, "infinite", canonicalizeQueryKeyPart(params ?? {})] as const
  };
}

export interface EndpointQueryConfig<TOutput> {
  readonly queryKey?: QueryKey;
  readonly staleTime?: number;
  readonly gcTime?: number;
  readonly enabled?: boolean;
  readonly requestOptions?: Omit<RequestCallOptions, "signal">;
  readonly select?: <TMapped = TOutput>(data: TOutput) => TMapped;
}

export interface EndpointQueryResultOptions<TOutput, TError = unknown> {
  readonly queryKey: QueryKey;
  readonly retry: boolean;
  readonly staleTime?: number;
  readonly gcTime?: number;
  readonly enabled?: boolean;
  readonly queryFn: (ctx: { readonly signal: AbortSignal }) => Promise<TOutput>;
  readonly __errorType?: TError;
}

export function endpointQueryOptions<TInput, TOutput, TError = unknown>(
  client: DataClient,
  endpoint: EndpointDescriptor<TInput, TOutput, TError>,
  input: TInput,
  config?: EndpointQueryConfig<TOutput>
): EndpointQueryResultOptions<TOutput, TError> {
  const key: QueryKey = config?.queryKey ?? [
    endpoint.operationId ?? `${endpoint.method}:${endpoint.path}`,
    canonicalizeQueryKeyPart(input ?? {})
  ];

  return queryOptions({
    queryKey: key,
    // Protocol-safe retries execute inside DataClient; avoid double retry amplification.
    retry: false,
    ...(config?.staleTime !== undefined ? { staleTime: config.staleTime } : {}),
    ...(config?.gcTime !== undefined ? { gcTime: config.gcTime } : {}),
    ...(config?.enabled !== undefined ? { enabled: config.enabled } : {}),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      client.request(endpoint, input, {
        ...(config?.requestOptions ?? {}),
        signal
      })
  }) as unknown as EndpointQueryResultOptions<TOutput, TError>;
}

export interface CursorPageShape<TItem = unknown> {
  readonly items: readonly TItem[];
  readonly nextCursor: string | null;
  readonly total?: number;
}

export interface CursorInfiniteConfig {
  readonly queryKey?: QueryKey;
  readonly pageSize?: number;
  readonly staleTime?: number;
  readonly requestOptions?: Omit<RequestCallOptions, "signal">;
}

export function cursorInfiniteQueryOptions<
  TInput extends { readonly query?: Record<string, unknown> },
  TPage extends CursorPageShape,
  TError = Error
>(
  client: DataClient,
  endpoint: EndpointDescriptor<TInput, TPage, TError>,
  baseInput: TInput,
  config?: CursorInfiniteConfig
) {
  const key: QueryKey = config?.queryKey ?? [
    endpoint.operationId ?? `${endpoint.method}:${endpoint.path}`,
    "cursor",
    canonicalizeQueryKeyPart(baseInput ?? {})
  ];

  return infiniteQueryOptions<
    TPage,
    TError,
    InfiniteData<TPage, string | undefined>,
    QueryKey,
    string | undefined
  >({
    queryKey: key,
    retry: false,
    ...(config?.staleTime !== undefined ? { staleTime: config.staleTime } : {}),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    queryFn: ({ pageParam, signal }) => {
      const mergedInput = {
        ...baseInput,
        query: {
          ...(baseInput?.query ?? {}),
          ...(pageParam !== undefined ? { cursor: pageParam } : {}),
          ...(config?.pageSize !== undefined ? { limit: config.pageSize } : {})
        }
      } as TInput;
      return client.request(endpoint, mergedInput, {
        ...(config?.requestOptions ?? {}),
        signal
      });
    }
  });
}

export interface OffsetPageShape<TItem = unknown> {
  readonly items: readonly TItem[];
  readonly offset: number;
  readonly limit: number;
  readonly total: number;
}

export interface OffsetInfiniteConfig {
  readonly queryKey?: QueryKey;
  readonly pageSize?: number;
  readonly staleTime?: number;
  readonly requestOptions?: Omit<RequestCallOptions, "signal">;
}

export function offsetInfiniteQueryOptions<
  TInput extends { readonly query?: Record<string, unknown> },
  TPage extends OffsetPageShape,
  TError = Error
>(
  client: DataClient,
  endpoint: EndpointDescriptor<TInput, TPage, TError>,
  baseInput: TInput,
  config?: OffsetInfiniteConfig
) {
  const key: QueryKey = config?.queryKey ?? [
    endpoint.operationId ?? `${endpoint.method}:${endpoint.path}`,
    "offset",
    canonicalizeQueryKeyPart(baseInput ?? {})
  ];

  return infiniteQueryOptions<
    TPage,
    TError,
    InfiniteData<TPage, number>,
    QueryKey,
    number
  >({
    queryKey: key,
    retry: false,
    ...(config?.staleTime !== undefined ? { staleTime: config.staleTime } : {}),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.items.length;
      return nextOffset < lastPage.total ? nextOffset : undefined;
    },
    queryFn: ({ pageParam, signal }) => {
      const mergedInput = {
        ...baseInput,
        query: {
          ...(baseInput?.query ?? {}),
          offset: pageParam,
          ...(config?.pageSize !== undefined ? { limit: config.pageSize } : {})
        }
      } as TInput;
      return client.request(endpoint, mergedInput, {
        ...(config?.requestOptions ?? {}),
        signal
      });
    }
  });
}

export function endpointMutationOptions<TInput, TOutput, TError = Error>(
  client: DataClient,
  endpoint: EndpointDescriptor<TInput, TOutput, TError>,
  requestOptions?: RequestCallOptions
) {
  return mutationOptions<TOutput, TError, TInput>({
    mutationKey: [endpoint.operationId ?? `${endpoint.method}:${endpoint.path}`],
    retry: false,
    mutationFn: (variables: TInput) =>
      client.request(endpoint, variables, requestOptions)
  });
}

export interface OptimisticMutationConfig<TCache, TInput, TOutput, TError = Error> {
  readonly client: DataClient;
  readonly endpoint: EndpointDescriptor<TInput, TOutput, TError>;
  readonly queryClient: QueryClient;
  readonly targetKey: QueryKey;
  readonly applyOptimistic: (current: TCache | undefined, variables: TInput) => TCache;
  readonly reconcileOnSuccess?: (
    result: TOutput,
    variables: TInput,
    current: TCache | undefined
  ) => TCache;
  readonly invalidateKeys?: readonly QueryKey[];
  readonly requestOptions?: RequestCallOptions;
}

export interface OptimisticSnapshot<TCache> {
  readonly previous: TCache | undefined;
}

export function createOptimisticMutationOptions<TCache, TInput, TOutput, TError = Error>(
  config: OptimisticMutationConfig<TCache, TInput, TOutput, TError>
) {
  return mutationOptions<TOutput, TError, TInput, OptimisticSnapshot<TCache>>({
    mutationKey: [
      config.endpoint.operationId ?? `${config.endpoint.method}:${config.endpoint.path}`
    ],
    retry: false,
    mutationFn: (variables: TInput) =>
      config.client.request(config.endpoint, variables, config.requestOptions),
    onMutate: async (variables: TInput): Promise<OptimisticSnapshot<TCache>> => {
      await config.queryClient.cancelQueries({ queryKey: config.targetKey });
      const previous = config.queryClient.getQueryData<TCache>(config.targetKey);
      const next = config.applyOptimistic(previous, variables);
      config.queryClient.setQueryData<TCache>(config.targetKey, next);
      return { previous };
    },
    onError: (_err, _variables, snapshot) => {
      if (snapshot) {
        config.queryClient.setQueryData<TCache | undefined>(
          config.targetKey,
          snapshot.previous
        );
      }
    },
    onSuccess: (result, variables) => {
      if (config.reconcileOnSuccess) {
        const current = config.queryClient.getQueryData<TCache>(config.targetKey);
        config.queryClient.setQueryData<TCache>(
          config.targetKey,
          config.reconcileOnSuccess(result, variables, current)
        );
      }
    },
    onSettled: async () => {
      const keysToInvalidate = config.invalidateKeys ?? [];
      for (const invKey of keysToInvalidate) {
        await config.queryClient.invalidateQueries({ queryKey: invKey });
      }
    }
  });
}

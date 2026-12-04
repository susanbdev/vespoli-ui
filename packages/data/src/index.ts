export {
  ContractValidationError,
  DataClientError,
  HttpStatusError,
  RequestAbortedError,
  RequestTimeoutError,
  TransportError,
  createDataClient,
  shouldRetryRequest
} from "./client.ts";
export type {
  DataClient,
  DataClientConfig,
  DataErrorKind,
  EndpointDescriptor,
  HttpMethod,
  RequestCallOptions,
  SchemaValidatorLike,
  ScopedAuthConfig,
  ValidationIssueLike
} from "./client.ts";

export {
  canonicalizeQueryKeyPart,
  createOptimisticMutationOptions,
  createQueryKeys,
  cursorInfiniteQueryOptions,
  endpointMutationOptions,
  endpointQueryOptions,
  offsetInfiniteQueryOptions
} from "./query.ts";
export type {
  CursorInfiniteConfig,
  CursorPageShape,
  EndpointQueryConfig,
  OffsetInfiniteConfig,
  OffsetPageShape,
  OptimisticMutationConfig,
  OptimisticSnapshot,
  QueryKeyFactory
} from "./query.ts";

export {
  SSR_PRIVATE_CACHE_HEADERS,
  createSSRQueryClient,
  dehydrateSafe,
  hydrateSafe,
  parseHydrationState,
  serializeHydrationState
} from "./ssr.ts";
export type { SSRQueryClientOptions } from "./ssr.ts";

export const DATA_SCHEMA_VERSION = 1 as const;

export type HttpMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ValidationIssueLike {
  readonly instancePath: string;
  readonly message: string;
  readonly keyword?: string;
}

export interface SchemaValidatorLike {
  validate(
    schema: unknown,
    payload: unknown,
    options?: {
      readonly direction?: "default" | "request" | "response";
      readonly targetPath?: string;
    }
  ):
    | { readonly ok: true; readonly value: unknown; readonly issues: readonly [] }
    | { readonly ok: false; readonly issues: readonly ValidationIssueLike[] };
}

export interface EndpointDescriptor<TInput = void, TOutput = unknown, TError = unknown> {
  readonly operationId?: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly auth?: "none" | "bearer";
  readonly requestSchema?: unknown;
  readonly querySchema?: unknown;
  readonly pathSchema?: unknown;
  readonly responseSchemas?: Readonly<Record<number, unknown>>;
  readonly validateRequest?: (body: unknown) => unknown;
  readonly validateResponse?: (payload: unknown, status: number) => TOutput;
  readonly __types?: {
    readonly input: TInput;
    readonly output: TOutput;
    readonly error: TError;
  };
}

export type DataErrorKind = "transport" | "timeout" | "abort" | "http" | "validation";

export abstract class DataClientError extends Error {
  abstract readonly kind: DataErrorKind;
  abstract readonly retryable: boolean;
}

export class TransportError extends DataClientError {
  readonly kind = "transport" as const;
  readonly retryable = true;

  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "TransportError";
  }
}

export class RequestTimeoutError extends DataClientError {
  readonly kind = "timeout" as const;
  readonly retryable = true;
  readonly timeoutMs: number;

  constructor(timeoutMs: number, url: string) {
    super(`Request timed out after ${timeoutMs}ms: ${url}`);
    this.name = "RequestTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export class RequestAbortedError extends DataClientError {
  readonly kind = "abort" as const;
  readonly retryable = false;

  constructor(url: string) {
    super(`Request aborted: ${url}`);
    this.name = "RequestAbortedError";
  }
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 502, 503, 504]);

export class HttpStatusError<TError = unknown> extends DataClientError {
  readonly kind = "http" as const;
  readonly status: number;
  readonly statusText: string;
  readonly body: TError;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(
    status: number,
    statusText: string,
    body: TError,
    retryAfterMs?: number
  ) {
    super(`HTTP ${status} ${statusText}`.trim());
    this.name = "HttpStatusError";
    this.status = status;
    this.statusText = statusText;
    this.body = body;
    this.retryable = RETRYABLE_HTTP_STATUSES.has(status);
    if (retryAfterMs !== undefined) {
      this.retryAfterMs = retryAfterMs;
    }
  }
}

export class ContractValidationError extends DataClientError {
  readonly kind = "validation" as const;
  readonly retryable = false;
  readonly direction: "request" | "response";
  readonly issues: readonly ValidationIssueLike[];

  constructor(
    direction: "request" | "response",
    message: string,
    issues: readonly ValidationIssueLike[]
  ) {
    super(message);
    this.name = "ContractValidationError";
    this.direction = direction;
    this.issues = issues;
  }
}

export interface ScopedAuthConfig {
  readonly allowedOrigin: string;
  readonly getBearerToken: () =>
    | string
    | undefined
    | Promise<string | undefined>;
}

export interface DataClientConfig {
  readonly baseUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly validator?: SchemaValidatorLike;
  readonly requireContractValidation?: boolean;
  readonly defaultTimeoutMs?: number;
  readonly maxReadRetries?: number;
  readonly retryBaseDelayMs?: number;
  readonly credentials?: RequestCredentials;
  readonly defaultHeaders?: Readonly<Record<string, string>>;
  readonly auth?: ScopedAuthConfig;
}

export interface RequestCallOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly maxRetries?: number;
  readonly idempotencyKey?: string;
  readonly allowMutationRetry?: boolean;
}

export interface DataClient {
  readonly baseUrl: string;
  request<TInput, TOutput, TError = unknown>(
    endpoint: EndpointDescriptor<TInput, TOutput, TError>,
    input: TInput,
    options?: RequestCallOptions
  ): Promise<TOutput>;
}

interface NormalizedInputShape {
  readonly path?: Readonly<Record<string, string | number>>;
  readonly query?: Readonly<Record<string, unknown>>;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly body?: unknown;
}

function interpolatePath(
  template: string,
  pathParams: Readonly<Record<string, string | number>> | undefined
): string {
  return template.replace(/\{([^}]+)\}/g, (_match, rawName: string) => {
    const val = pathParams?.[rawName];
    if (val === undefined || val === null || String(val).length === 0) {
      throw new ContractValidationError(
        "request",
        `Missing required path parameter "${rawName}"`,
        [{ instancePath: `/path/${rawName}`, message: "Required path parameter is empty" }]
      );
    }
    const str = String(val);
    if (str === "." || str === ".." || str.includes("/") || str.includes("\\")) {
      throw new ContractValidationError(
        "request",
        `Unsafe path traversal characters in parameter "${rawName}"`,
        [{ instancePath: `/path/${rawName}`, message: "Path segment may not contain slashes or .." }]
      );
    }
    return encodeURIComponent(str);
  });
}

function appendQueryParams(
  url: URL,
  query: Readonly<Record<string, unknown>> | undefined
): void {
  if (!query) return;
  for (const key of Object.keys(query).sort()) {
    const val = query[key];
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item !== undefined) {
          url.searchParams.append(key, String(item));
        }
      }
    } else if (val === null) {
      url.searchParams.set(key, "");
    } else {
      url.searchParams.set(key, String(val));
    }
  }
}

const SAFE_READ_METHODS = new Set<HttpMethod>(["GET", "HEAD"]);

export function shouldRetryRequest(
  method: HttpMethod,
  attempt: number,
  maxRetries: number,
  error: unknown,
  options?: Pick<RequestCallOptions, "idempotencyKey" | "allowMutationRetry">
): boolean {
  if (attempt >= maxRetries) return false;
  const isSafeMethod = SAFE_READ_METHODS.has(method);
  const isAuthorizedIdempotentMutation =
    !isSafeMethod &&
    Boolean(options?.idempotencyKey) &&
    options?.allowMutationRetry === true;

  if (!isSafeMethod && !isAuthorizedIdempotentMutation) {
    return false;
  }

  if (error instanceof DataClientError) {
    return error.retryable;
  }
  return false;
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 10_000);
  }
  return undefined;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RequestAbortedError("backoff"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new RequestAbortedError("backoff"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function createDataClient(config: DataClientConfig): DataClient {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new Error("createDataClient requires global fetch or explicit fetchImpl");
  }

  const baseOrigin = new URL(config.baseUrl).origin;
  const baseNormalized = config.baseUrl.replace(/\/+$/, "");
  const allowedAuthOrigin = config.auth
    ? new URL(config.auth.allowedOrigin).origin
    : null;
  const defaultTimeoutMs = config.defaultTimeoutMs ?? 10_000;
  const defaultMaxReadRetries = config.maxReadRetries ?? 2;
  const retryBaseDelayMs = config.retryBaseDelayMs ?? 25;

  const requireValidation = config.requireContractValidation ?? true;

  const runValidator = (
    schema: unknown,
    payload: unknown,
    direction: "request" | "response",
    targetPath: string,
    hasInlineValidator = false
  ): unknown => {
    if (!schema) return payload;
    if (!config.validator) {
      if (requireValidation && !hasInlineValidator) {
        throw new ContractValidationError(
          direction,
          `Contract schema present on ${targetPath}, but DataClient has no configured validator`,
          [{ instancePath: "/", message: "Missing SchemaValidator instance" }]
        );
      }
      return payload;
    }
    const result = config.validator.validate(schema, payload, {
      direction,
      targetPath
    });
    if (!result.ok) {
      const msg = result.issues
        .slice(0, 3)
        .map((i) => `${i.instancePath} ${i.message}`)
        .join("; ");
      throw new ContractValidationError(
        direction,
        `Contract ${direction} validation failed (${targetPath}): ${msg}`,
        result.issues
      );
    }
    return result.value;
  };

  return {
    baseUrl: baseNormalized,

    async request<TInput, TOutput, TError = unknown>(
      endpoint: EndpointDescriptor<TInput, TOutput, TError>,
      input: TInput,
      options?: RequestCallOptions
    ): Promise<TOutput> {
      const normalized = (input ?? {}) as NormalizedInputShape;
      if (endpoint.pathSchema && normalized.path !== undefined) {
        runValidator(endpoint.pathSchema, normalized.path, "request", `${endpoint.path}#path`);
      }
      if (endpoint.querySchema && normalized.query !== undefined) {
        runValidator(endpoint.querySchema, normalized.query, "request", `${endpoint.path}#query`);
      }

      const relPath = interpolatePath(endpoint.path, normalized.path);
      const resolvedUrl =
        relPath.startsWith("http://") || relPath.startsWith("https://")
          ? new URL(relPath)
          : new URL(
              `${baseNormalized}${relPath.startsWith("/") ? relPath : `/${relPath}`}`
            );

      appendQueryParams(resolvedUrl, normalized.query);

      let serializedBody: string | undefined;
      if (normalized.body !== undefined) {
        let bodyVal: unknown = normalized.body;
        if (endpoint.validateRequest) {
          bodyVal = endpoint.validateRequest(bodyVal);
        }
        bodyVal = runValidator(
          endpoint.requestSchema,
          bodyVal,
          "request",
          `${endpoint.method} ${endpoint.path}`,
          Boolean(endpoint.validateRequest)
        );
        serializedBody = JSON.stringify(bodyVal);
      }

      const headers: Record<string, string> = {
        Accept: "application/json",
        ...(config.defaultHeaders ?? {})
      };
      if (serializedBody !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      if (options?.idempotencyKey) {
        headers["Idempotency-Key"] = options.idempotencyKey;
      }
      for (const [k, v] of Object.entries(normalized.headers ?? {})) {
        if (v !== undefined) headers[k] = v;
      }
      for (const [k, v] of Object.entries(options?.headers ?? {})) {
        if (v !== undefined) headers[k] = v;
      }

      // Origin-scoped credential attachment: NEVER attach credentials cross-origin!
      if (
        config.auth &&
        allowedAuthOrigin !== null &&
        resolvedUrl.origin === allowedAuthOrigin &&
        resolvedUrl.origin === baseOrigin &&
        headers.Authorization === undefined &&
        headers.authorization === undefined
      ) {
        const token = await config.auth.getBearerToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }

      const maxRetries =
        options?.maxRetries ??
        (SAFE_READ_METHODS.has(endpoint.method)
          ? defaultMaxReadRetries
          : options?.allowMutationRetry && options.idempotencyKey
            ? 1
            : 0);
      const timeoutMs = options?.timeoutMs ?? defaultTimeoutMs;
      const urlString = resolvedUrl.toString();

      for (let attempt = 0; ; attempt += 1) {
        if (options?.signal?.aborted) {
          throw new RequestAbortedError(urlString);
        }

        const controller = new AbortController();
        let timedOut = false;
        let callerAborted = false;

        const onCallerAbort = () => {
          callerAborted = true;
          controller.abort();
        };
        options?.signal?.addEventListener("abort", onCallerAbort, { once: true });

        const timer =
          timeoutMs > 0
            ? setTimeout(() => {
                timedOut = true;
                controller.abort();
              }, timeoutMs)
            : null;

        try {
          let response: Response;
          try {
            response = await fetchFn(urlString, {
              method: endpoint.method,
              headers,
              body: serializedBody,
              credentials: config.credentials ?? "same-origin",
              signal: controller.signal
            });
          } catch (err) {
            if (callerAborted || options?.signal?.aborted) {
              throw new RequestAbortedError(urlString);
            }
            if (timedOut) {
              throw new RequestTimeoutError(timeoutMs, urlString);
            }
            throw new TransportError(
              err instanceof Error ? err.message : "Network request failed",
              err
            );
          }

          const contentType = response.headers.get("content-type") ?? "";
          let parsedBody: unknown = undefined;
          if (response.status !== 204 && endpoint.method !== "HEAD") {
            const rawText = await response.text();
            if (rawText.length > 0) {
              if (contentType.includes("json")) {
                try {
                  parsedBody = JSON.parse(rawText) as unknown;
                } catch {
                  throw new ContractValidationError(
                    "response",
                    `Malformed JSON payload from ${endpoint.method} ${endpoint.path}`,
                    [{ instancePath: "/", message: "Invalid JSON syntax" }]
                  );
                }
              } else {
                parsedBody = rawText;
              }
            }
          }

          if (!response.ok) {
            const errSchema = endpoint.responseSchemas?.[response.status];
            if (errSchema && parsedBody !== undefined && config.validator) {
              const checkedErr = config.validator.validate(errSchema, parsedBody, {
                direction: "response",
                targetPath: `${endpoint.method} ${endpoint.path} (${response.status})`
              });
              if (checkedErr.ok) {
                parsedBody = checkedErr.value;
              }
            }
            throw new HttpStatusError<TError>(
              response.status,
              response.statusText,
              parsedBody as TError,
              parseRetryAfterMs(response.headers.get("retry-after"))
            );
          }

          let validatedOutput: unknown = parsedBody;
          const declaredResponseMap = endpoint.responseSchemas;
          const hasDeclaredResponses =
            declaredResponseMap !== undefined &&
            Object.keys(declaredResponseMap).length > 0;
          const okSchema = declaredResponseMap?.[response.status];
          if (okSchema !== undefined) {
            validatedOutput = runValidator(
              okSchema,
              validatedOutput,
              "response",
              `${endpoint.method} ${endpoint.path} (${response.status})`,
              Boolean(endpoint.validateResponse)
            );
          } else if (
            hasDeclaredResponses &&
            requireValidation &&
            !endpoint.validateResponse &&
            response.status !== 204 &&
            endpoint.method !== "HEAD"
          ) {
            throw new ContractValidationError(
              "response",
              `Undeclared success status ${response.status} from ${endpoint.method} ${endpoint.path}`,
              [
                {
                  instancePath: "/",
                  message: `Response status ${response.status} has no declared contract schema`
                }
              ]
            );
          }
          if (endpoint.validateResponse) {
            validatedOutput = endpoint.validateResponse(
              validatedOutput,
              response.status
            );
          }
          return validatedOutput as TOutput;
        } catch (err) {
          if (shouldRetryRequest(endpoint.method, attempt, maxRetries, err, options)) {
            const delayMs =
              err instanceof HttpStatusError && err.retryAfterMs !== undefined
                ? err.retryAfterMs
                : retryBaseDelayMs * Math.pow(2, attempt);
            await sleepWithAbort(delayMs, options?.signal);
            continue;
          }
          throw err;
        } finally {
          if (timer !== null) clearTimeout(timer);
          options?.signal?.removeEventListener("abort", onCallerAbort);
        }
      }
    }
  };
}

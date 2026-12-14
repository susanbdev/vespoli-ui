export type QueryHistoryMode = "replace" | "push";

export interface QueryCommitOptions {
  readonly history?: QueryHistoryMode;
  readonly scroll?: boolean;
}

export interface QueryFormatOptions {
  readonly omitDefaults?: boolean;
  readonly prefix?: boolean;
}

export interface ArrayCodecOptions {
  readonly format?: "repeat" | "comma";
  readonly maxItems?: number;
}

export interface JsonCodecOptions {
  readonly maxBytes?: number;
  readonly maxDepth?: number;
}

export interface QueryCodec<T, HasDefault extends boolean = boolean> {
  readonly kind: string;
  readonly hasDefault: HasDefault;
  readonly defaultValue: T | undefined;
  readonly optionalFlag: boolean;
  readonly arrayFormat?: "repeat" | "comma";
  parse(rawValues: readonly string[]): T | undefined;
  serialize(value: T): string[];
  equals(a: T, b: T): boolean;
  default(value: T): QueryCodec<T, true>;
  optional(): QueryCodec<T | undefined, false>;
  validate(predicate: (value: T) => boolean): QueryCodec<T, HasDefault>;
}

export interface NumberCodec<HasDefault extends boolean = boolean>
  extends QueryCodec<number, HasDefault> {
  min(value: number): NumberCodec<HasDefault>;
  max(value: number): NumberCodec<HasDefault>;
  default(value: number): NumberCodec<true>;
  optional(): QueryCodec<number | undefined, false>;
  validate(predicate: (value: number) => boolean): NumberCodec<HasDefault>;
}

export interface StringCodec<HasDefault extends boolean = boolean>
  extends QueryCodec<string, HasDefault> {
  min(length: number): StringCodec<HasDefault>;
  max(length: number): StringCodec<HasDefault>;
  pattern(regex: RegExp): StringCodec<HasDefault>;
  default(value: string): StringCodec<true>;
  optional(): QueryCodec<string | undefined, false>;
  validate(predicate: (value: string) => boolean): StringCodec<HasDefault>;
}

export interface ArrayCodec<T, HasDefault extends boolean = boolean>
  extends QueryCodec<readonly T[], HasDefault> {
  min(length: number): ArrayCodec<T, HasDefault>;
  max(length: number): ArrayCodec<T, HasDefault>;
  default(value: readonly T[]): ArrayCodec<T, true>;
  optional(): QueryCodec<readonly T[] | undefined, false>;
  validate(predicate: (value: readonly T[]) => boolean): ArrayCodec<T, HasDefault>;
}

export type QuerySchema = Readonly<Record<string, QueryCodec<any, boolean>>>;

export type InferCodec<C> =
  C extends QueryCodec<infer V, infer HasDefault>
    ? HasDefault extends true
      ? Exclude<V, undefined>
      : V | undefined
    : never;

export type QueryValues<S extends QuerySchema> = {
  readonly [K in keyof S]: InferCodec<S[K]>;
};

export type QueryPatch<S extends QuerySchema> = {
  readonly [K in keyof S]?: InferCodec<S[K]> | null | undefined;
};

export interface QueryMergeResult {
  readonly search: string;
  readonly changed: boolean;
}

export interface QueryBatcher<S extends QuerySchema> {
  enqueue(patch: QueryPatch<S>, options?: QueryCommitOptions): Promise<void>;
  flush(): Promise<void>;
  clear(): void;
}

const BANNED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const DEFAULT_MAX_JSON_BYTES = 8192;
const DEFAULT_MAX_JSON_DEPTH = 16;

function compareDeep(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!compareDeep(a[i], b[i])) return false;
    }
    return true;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (!compareDeep(keysA, keysB)) return false;
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    for (const k of keysA) {
      if (!compareDeep(recA[k], recB[k])) return false;
    }
    return true;
  }
  return false;
}

function measureJsonDepth(value: unknown, maxDepth: number): boolean {
  const stack: Array<{ readonly node: unknown; readonly depth: number }> = [
    { node: value, depth: 0 }
  ];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (depth > maxDepth) return false;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item !== null && typeof item === "object") {
          stack.push({ node: item, depth: depth + 1 });
        }
      }
    } else if (node !== null && typeof node === "object") {
      for (const val of Object.values(node)) {
        if (val !== null && typeof val === "object") {
          stack.push({ node: val, depth: depth + 1 });
        }
      }
    }
  }
  return true;
}

function safeJsonReviver(key: string, value: unknown): unknown {
  if (BANNED_KEYS.has(key)) return undefined;
  return value;
}

function buildCodec<T, HasDefault extends boolean = false>(config: {
  readonly kind: string;
  readonly hasDefault?: HasDefault;
  readonly defaultValue?: T;
  readonly optionalFlag?: boolean;
  readonly arrayFormat?: "repeat" | "comma";
  readonly parse: (rawValues: readonly string[]) => T | undefined;
  readonly serialize: (value: T) => string[];
  readonly equals?: (a: T, b: T) => boolean;
  readonly validator?: (value: T) => boolean;
}): QueryCodec<T, HasDefault> {
  const hasDefault = (config.hasDefault === true) as HasDefault;
  const defaultValue = config.defaultValue;
  const optionalFlag = config.optionalFlag === true;
  const equals = config.equals ?? compareDeep;
  const validator = config.validator;

  function parseWithFallback(rawValues: readonly string[]): T | undefined {
    const parsed = config.parse(rawValues);
    if (parsed !== undefined && (!validator || validator(parsed))) {
      return parsed;
    }
    return hasDefault ? defaultValue : undefined;
  }

  return {
    kind: config.kind,
    hasDefault,
    defaultValue,
    optionalFlag,
    arrayFormat: config.arrayFormat,
    parse: parseWithFallback,
    serialize: config.serialize,
    equals,
    default(value: T): QueryCodec<T, true> {
      return buildCodec<T, true>({
        ...config,
        hasDefault: true,
        defaultValue: value,
        optionalFlag: false
      });
    },
    optional(): QueryCodec<T | undefined, false> {
      return buildCodec<T | undefined, false>({
        ...config,
        hasDefault: false,
        defaultValue: undefined,
        optionalFlag: true,
        parse: config.parse,
        serialize: (val) => (val === undefined ? [] : config.serialize(val)),
        equals: (a, b) =>
          a === undefined || b === undefined ? a === b : equals(a, b),
        validator: validator
          ? (val) => val === undefined || validator(val)
          : undefined
      });
    },
    validate(predicate: (value: T) => boolean): QueryCodec<T, HasDefault> {
      return buildCodec<T, HasDefault>({
        ...config,
        hasDefault,
        defaultValue,
        optionalFlag,
        equals,
        validator: validator
          ? (value) => validator(value) && predicate(value)
          : predicate
      });
    }
  };
}

function makeStringCodec<HasDefault extends boolean = false>(
  constraints: {
    readonly minLen?: number;
    readonly maxLen?: number;
    readonly patternRe?: RegExp;
    readonly hasDefault?: HasDefault;
    readonly defaultValue?: string;
    readonly optionalFlag?: boolean;
    readonly validator?: (v: string) => boolean;
  } = {}
): StringCodec<HasDefault> {
  const base = buildCodec<string, HasDefault>({
    kind: "string",
    hasDefault: constraints.hasDefault,
    defaultValue: constraints.defaultValue,
    optionalFlag: constraints.optionalFlag,
    validator(val) {
      if (constraints.minLen !== undefined && val.length < constraints.minLen) {
        return false;
      }
      if (constraints.maxLen !== undefined && val.length > constraints.maxLen) {
        return false;
      }
      if (constraints.patternRe && !constraints.patternRe.test(val)) {
        return false;
      }
      return constraints.validator ? constraints.validator(val) : true;
    },
    parse(raw) {
      if (raw.length === 0) return undefined;
      return raw[raw.length - 1];
    },
    serialize(value) {
      return [value];
    }
  });

  return {
    ...base,
    min: (length) => makeStringCodec<HasDefault>({ ...constraints, minLen: length }),
    max: (length) => makeStringCodec<HasDefault>({ ...constraints, maxLen: length }),
    pattern: (regex) => makeStringCodec<HasDefault>({ ...constraints, patternRe: regex }),
    default: (value) =>
      makeStringCodec<true>({ ...constraints, hasDefault: true, defaultValue: value }),
    optional: () => base.optional(),
    validate: (predicate) =>
      makeStringCodec<HasDefault>({
        ...constraints,
        validator: constraints.validator
          ? (v) => constraints.validator!(v) && predicate(v)
          : predicate
      })
  };
}

function makeNumberCodec<HasDefault extends boolean = false>(
  integerOnly: boolean,
  constraints: {
    readonly minVal?: number;
    readonly maxVal?: number;
    readonly hasDefault?: HasDefault;
    readonly defaultValue?: number;
    readonly optionalFlag?: boolean;
    readonly validator?: (v: number) => boolean;
  } = {}
): NumberCodec<HasDefault> {
  const base = buildCodec<number, HasDefault>({
    kind: integerOnly ? "integer" : "number",
    hasDefault: constraints.hasDefault,
    defaultValue: constraints.defaultValue,
    optionalFlag: constraints.optionalFlag,
    validator(val) {
      if (!Number.isFinite(val)) return false;
      if (integerOnly && !Number.isInteger(val)) return false;
      if (constraints.minVal !== undefined && val < constraints.minVal) return false;
      if (constraints.maxVal !== undefined && val > constraints.maxVal) return false;
      return constraints.validator ? constraints.validator(val) : true;
    },
    parse(raw) {
      if (raw.length === 0) return undefined;
      const last = raw[raw.length - 1]!.trim();
      if (!last) return undefined;
      const num = Number(last);
      if (!Number.isFinite(num)) return undefined;
      if (integerOnly && !Number.isInteger(num)) return undefined;
      return num;
    },
    serialize(value) {
      if (!Number.isFinite(value)) return [];
      return [String(integerOnly ? Math.trunc(value) : value)];
    }
  });

  return {
    ...base,
    min: (value) =>
      makeNumberCodec<HasDefault>(integerOnly, { ...constraints, minVal: value }),
    max: (value) =>
      makeNumberCodec<HasDefault>(integerOnly, { ...constraints, maxVal: value }),
    default: (value) =>
      makeNumberCodec<true>(integerOnly, {
        ...constraints,
        hasDefault: true,
        defaultValue: value
      }),
    optional: () => base.optional(),
    validate: (predicate) =>
      makeNumberCodec<HasDefault>(integerOnly, {
        ...constraints,
        validator: constraints.validator
          ? (v) => constraints.validator!(v) && predicate(v)
          : predicate
      })
  };
}

function makeBooleanCodec(): QueryCodec<boolean, false> {
  return buildCodec<boolean, false>({
    kind: "boolean",
    parse(raw) {
      if (raw.length === 0) return undefined;
      const token = raw[raw.length - 1]!.trim().toLowerCase();
      if (token === "true" || token === "1") return true;
      if (token === "false" || token === "0") return false;
      return undefined;
    },
    serialize(value) {
      return [value ? "true" : "false"];
    }
  });
}

function makeEnumCodec<const T extends readonly [string, ...string[]]>(
  values: T
): QueryCodec<T[number], false> {
  const allowed = new Set<string>(values);
  return buildCodec<T[number], false>({
    kind: "enum",
    parse(raw) {
      if (raw.length === 0) return undefined;
      const val = raw[raw.length - 1]!;
      return allowed.has(val) ? (val as T[number]) : undefined;
    },
    serialize(value) {
      return [value];
    }
  });
}

function makeArrayCodec<T, HasDefault extends boolean = false>(
  itemCodec: QueryCodec<T, boolean>,
  options: ArrayCodecOptions = {},
  constraints: {
    readonly minItems?: number;
    readonly maxItems?: number;
    readonly hasDefault?: HasDefault;
    readonly defaultValue?: readonly T[];
    readonly validator?: (v: readonly T[]) => boolean;
  } = {}
): ArrayCodec<T, HasDefault> {
  const format = options.format ?? "repeat";
  const hardMax = options.maxItems ?? 256;

  const base = buildCodec<readonly T[], HasDefault>({
    kind: "array",
    arrayFormat: format,
    hasDefault: constraints.hasDefault,
    defaultValue: constraints.defaultValue,
    validator(val) {
      if (constraints.minItems !== undefined && val.length < constraints.minItems) {
        return false;
      }
      const cap =
        constraints.maxItems !== undefined
          ? Math.min(hardMax, constraints.maxItems)
          : hardMax;
      if (val.length > cap) return false;
      return constraints.validator ? constraints.validator(val) : true;
    },
    parse(raw) {
      if (raw.length === 0) return undefined;
      const tokens: string[] = [];
      if (format === "comma") {
        for (const entry of raw) {
          let start = 0;
          while (start <= entry.length) {
            const comma = entry.indexOf(",", start);
            const end = comma < 0 ? entry.length : comma;
            if (end > start) {
              tokens.push(entry.slice(start, end));
              if (tokens.length > hardMax) return undefined;
            }
            if (comma < 0) break;
            start = comma + 1;
          }
        }
      } else {
        if (raw.length > hardMax) return undefined;
        tokens.push(...raw);
      }
      if (tokens.length > hardMax) return undefined;
      const items: T[] = [];
      for (const token of tokens) {
        const parsedItem = itemCodec.parse([token]);
        if (parsedItem !== undefined) {
          items.push(parsedItem);
        }
      }
      return Object.freeze(items);
    },
    serialize(values) {
      const encoded: string[] = [];
      for (const item of values) {
        const parts = itemCodec.serialize(item);
        if (parts.length > 0) encoded.push(parts[0]!);
      }
      if (format === "comma") {
        return encoded.length > 0 ? [encoded.join(",")] : [];
      }
      return encoded;
    }
  });

  return {
    ...base,
    min: (length) =>
      makeArrayCodec<T, HasDefault>(itemCodec, options, {
        ...constraints,
        minItems: length
      }),
    max: (length) =>
      makeArrayCodec<T, HasDefault>(itemCodec, options, {
        ...constraints,
        maxItems: length
      }),
    default: (value) =>
      makeArrayCodec<T, true>(itemCodec, options, {
        ...constraints,
        hasDefault: true,
        defaultValue: value
      }),
    optional: () => base.optional(),
    validate: (predicate) =>
      makeArrayCodec<T, HasDefault>(itemCodec, options, {
        ...constraints,
        validator: constraints.validator
          ? (v) => constraints.validator!(v) && predicate(v)
          : predicate
      })
  };
}

function makeDateCodec(): QueryCodec<Date, false> {
  return buildCodec<Date, false>({
    kind: "date",
    parse(raw) {
      if (raw.length === 0) return undefined;
      const token = raw[raw.length - 1]!.trim();
      const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[Tt ])/.exec(token);
      if (!match) return undefined;
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
      const calCheck = new Date(Date.UTC(year, month - 1, day));
      if (
        calCheck.getUTCFullYear() !== year ||
        calCheck.getUTCMonth() !== month - 1 ||
        calCheck.getUTCDate() !== day
      ) {
        return undefined;
      }
      const date = new Date(token);
      if (!Number.isFinite(date.getTime())) return undefined;
      return date;
    },
    serialize(value) {
      if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return [];
      return [value.toISOString()];
    }
  });
}

function measureUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 3;
}

function makeJsonCodec<T = unknown>(
  validateShape?: (value: unknown) => value is T,
  options: JsonCodecOptions = {}
): QueryCodec<T, false> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_JSON_DEPTH;

  return buildCodec<T, false>({
    kind: "json",
    parse(raw) {
      if (raw.length === 0) return undefined;
      const text = raw[raw.length - 1]!;
      if (!text || measureUtf8Bytes(text) > maxBytes) return undefined;
      try {
        const parsed = JSON.parse(text, safeJsonReviver) as unknown;
        if (!measureJsonDepth(parsed, maxDepth)) return undefined;
        if (validateShape && !validateShape(parsed)) return undefined;
        return parsed as T;
      } catch {
        return undefined;
      }
    },
    serialize(value) {
      if (value === undefined) return [];
      const encoded = JSON.stringify(value);
      if (encoded === undefined) return [];
      if (measureUtf8Bytes(encoded) > maxBytes) {
        throw new Error("Serialized JSON query value exceeds maxBytes ceiling");
      }
      return [encoded];
    }
  });
}

export const q = Object.freeze({
  string: (): StringCodec<false> => makeStringCodec<false>(),
  number: (): NumberCodec<false> => makeNumberCodec<false>(false),
  integer: (): NumberCodec<false> => makeNumberCodec<false>(true),
  boolean: makeBooleanCodec,
  enum: makeEnumCodec,
  array: <T>(
    itemCodec: QueryCodec<T, boolean>,
    options?: ArrayCodecOptions
  ): ArrayCodec<T, false> => makeArrayCodec<T, false>(itemCodec, options),
  date: makeDateCodec,
  json: makeJsonCodec
});

const MAX_QUERY_STRING_CHARS = 16384;
const MAX_QUERY_PARAMS = 256;

function parseSearchParams(search: string | URLSearchParams): URLSearchParams {
  if (typeof search === "string") {
    const raw = search.startsWith("?") ? search.slice(1) : search;
    if (raw.length > MAX_QUERY_STRING_CHARS) {
      return new URLSearchParams(raw.slice(0, MAX_QUERY_STRING_CHARS));
    }
    return new URLSearchParams(raw);
  }
  const str = search.toString();
  if (str.length > MAX_QUERY_STRING_CHARS) {
    return new URLSearchParams(str.slice(0, MAX_QUERY_STRING_CHARS));
  }
  return new URLSearchParams(str);
}

function indexSearchParams(params: URLSearchParams): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  let count = 0;
  for (const [key, val] of params.entries()) {
    count += 1;
    if (count > MAX_QUERY_PARAMS) break;
    if (BANNED_KEYS.has(key)) continue;
    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = [];
      byKey.set(key, bucket);
    }
    bucket.push(val);
  }
  return byKey;
}

export function parseQuery<S extends QuerySchema>(
  search: string | URLSearchParams,
  schema: S
): QueryValues<S> {
  const indexed = indexSearchParams(parseSearchParams(search));
  const out = Object.create(null) as Record<string, unknown>;

  for (const key of Object.keys(schema)) {
    if (BANNED_KEYS.has(key)) continue;
    const codec = schema[key]!;
    const raw = indexed.get(key) ?? [];
    out[key] = codec.parse(raw);
  }
  return Object.freeze(out) as QueryValues<S>;
}

export function formatQuery<S extends QuerySchema>(
  values: Partial<QueryValues<S>>,
  schema: S,
  options: QueryFormatOptions = {}
): string {
  const omitDefaults = options.omitDefaults !== false;
  const params = new URLSearchParams();

  for (const key of Object.keys(schema).sort()) {
    if (BANNED_KEYS.has(key)) continue;
    const codec = schema[key]!;
    const val = values[key as keyof S];
    if (val === undefined || val === null) continue;
    if (
      omitDefaults &&
      codec.hasDefault &&
      codec.defaultValue !== undefined &&
      codec.equals(val, codec.defaultValue)
    ) {
      continue;
    }
    for (const token of codec.serialize(val)) {
      params.append(key, token);
    }
  }

  const encoded = params.toString();
  if (!encoded) return "";
  return options.prefix === false ? encoded : "?" + encoded;
}

export function mergeQuery<S extends QuerySchema>(
  currentSearch: string,
  patch: QueryPatch<S>,
  schema: S,
  options: QueryFormatOptions = {}
): QueryMergeResult {
  const omitDefaults = options.omitDefaults !== false;
  const indexed = indexSearchParams(parseSearchParams(currentSearch));
  const next = new URLSearchParams();

  const allKeys = new Set<string>();
  for (const key of indexed.keys()) {
    allKeys.add(key);
  }
  for (const key of Object.keys(schema)) {
    if (!BANNED_KEYS.has(key)) allKeys.add(key);
  }

  for (const key of [...allKeys].sort()) {
    if (BANNED_KEYS.has(key)) continue;
    if (!Object.hasOwn(schema, key)) {
      const preserved = indexed.get(key);
      if (preserved) {
        for (const raw of preserved) {
          next.append(key, raw);
        }
      }
      continue;
    }

    const codec = schema[key]!;
    let nextValue: unknown;
    if (Object.hasOwn(patch, key)) {
      nextValue = patch[key as keyof S];
    } else {
      nextValue = codec.parse(indexed.get(key) ?? []);
    }

    if (nextValue === undefined || nextValue === null) continue;
    if (
      omitDefaults &&
      codec.hasDefault &&
      codec.defaultValue !== undefined &&
      codec.equals(nextValue, codec.defaultValue)
    ) {
      continue;
    }
    for (const token of codec.serialize(nextValue)) {
      next.append(key, token);
    }
  }

  const nextStr = next.toString();
  const formatted = nextStr ? (options.prefix === false ? nextStr : "?" + nextStr) : "";
  const canonicalCurrent = currentSearch.startsWith("?")
    ? currentSearch.slice(1)
    : currentSearch;
  const changed = nextStr !== canonicalCurrent;

  return {
    search: formatted,
    changed
  };
}

export function createQueryBatcher<S extends QuerySchema>(
  commit: (
    patch: QueryPatch<S>,
    options: Required<QueryCommitOptions>
  ) => Promise<void> | void
): QueryBatcher<S> {
  let pendingPatch: Record<string, unknown> = Object.create(null);
  let pendingOptions: Required<QueryCommitOptions> = {
    history: "replace",
    scroll: false
  };
  let scheduled = false;
  let pendingPromise: Promise<void> | null = null;
  let resolveWaiters: (() => void) | null = null;
  let rejectWaiters: ((err: unknown) => void) | null = null;
  let flushTail: Promise<void> = Promise.resolve();

  function resetQueue(resolveExisting: boolean = false): void {
    const prevResolve = resolveWaiters;
    pendingPatch = Object.create(null);
    pendingOptions = { history: "replace", scroll: false };
    scheduled = false;
    pendingPromise = null;
    resolveWaiters = null;
    rejectWaiters = null;
    if (resolveExisting) {
      prevResolve?.();
    }
  }

  function flush(): Promise<void> {
    if (!scheduled) return flushTail;
    const patchToApply = pendingPatch as QueryPatch<S>;
    const optionsToApply = pendingOptions;
    const resolve = resolveWaiters;
    const reject = rejectWaiters;
    resetQueue(false);

    const runStep = async () => {
      try {
        await commit(patchToApply, optionsToApply);
        resolve?.();
      } catch (err) {
        reject?.(err);
      }
    };
    flushTail = flushTail.then(runStep, runStep);
    return flushTail;
  }

  function enqueue(
    patch: QueryPatch<S>,
    options: QueryCommitOptions = {}
  ): Promise<void> {
    for (const [k, v] of Object.entries(patch)) {
      if (BANNED_KEYS.has(k)) continue;
      pendingPatch[k] = v;
    }
    if (options.history === "push") {
      pendingOptions = { ...pendingOptions, history: "push" };
    }
    if (options.scroll === true) {
      pendingOptions = { ...pendingOptions, scroll: true };
    }

    if (!scheduled) {
      scheduled = true;
      pendingPromise = new Promise<void>((resolve, reject) => {
        resolveWaiters = resolve;
        rejectWaiters = reject;
      });
      queueMicrotask(() => {
        void flush();
      });
    }
    return pendingPromise!;
  }

  return {
    enqueue,
    flush,
    clear: () => resetQueue(true)
  };
}

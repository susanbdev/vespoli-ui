export interface OpenApiInfo {
  readonly title: string;
  readonly version: string;
  readonly description?: string;
}

export const CONTRACTS_SCHEMA_VERSION = 1 as const;

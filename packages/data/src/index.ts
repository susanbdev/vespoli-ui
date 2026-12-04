export interface EndpointSpec<Req = void, Res = unknown> {
  readonly method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly __req?: Req;
  readonly __res?: Res;
}

export const DATA_SCHEMA_VERSION = 1 as const;

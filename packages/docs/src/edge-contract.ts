import { defineRoute, s, toEndpointContract } from "../../contracts/src/schema.ts";

export const EdgeDeploymentsListSchema = s.array(
  s.object({
    id: s.string(),
    service: s.string(),
    environment: s.enum(["staging", "production"]),
    status: s.enum(["active", "paused", "archived"]),
    notes: s.nullable(s.string())
  })
);

export const listEdgeDeploymentsEndpoint = toEndpointContract(
  defineRoute({
    operationId: "listEdgeDeployments",
    method: "GET",
    path: "/api/deployments",
    summary: "Fetch edge deployments for SSR showcase.",
    responses: {
      200: {
        description: "Deployment list",
        schema: EdgeDeploymentsListSchema
      }
    }
  })
);

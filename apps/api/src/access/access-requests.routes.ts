import { z } from "zod";
import { ACCESS_REQUEST_STATUSES } from "../db/enums.ts";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { AccessRequestsService } from "./access-requests.service.ts";

const submit = strict({
  buildingId: uuid,
  name: z.string().min(1).max(120),
  email: z.email().max(254),
  message: z.string().max(500).optional(),
});

export function accessRequestsRoutes(requests: AccessRequestsService): Route[] {
  return [
    // Open to anyone: the answer is the same whether or not the Building exists.
    route({
      method: "POST",
      path: "/access-requests",
      anonymous: true,
      status: 202,
      // Per address, and per email so one inbox cannot be flooded from many addresses.
      rateLimit: [
        { name: "access-requests", limit: 10, windowSeconds: 3600 },
        { name: "access-requests", limit: 3, windowSeconds: 86_400, bodyKey: "email" },
      ],
      body: submit,
      handler: async ({ body }) => {
        await requests.submit(body);
      },
    }),
    route({
      method: "GET",
      path: "/organizations/:organizationId/access-requests",
      permission: "access_requests.view",
      params: organizationParams,
      query: strict({ status: z.enum(ACCESS_REQUEST_STATUSES).optional() }),
      handler: ({ params, query }) => requests.list(params.organizationId, query.status),
    }),
    route({
      method: "POST",
      path: "/organizations/:organizationId/access-requests/:requestId/approve",
      permission: "access_requests.review",
      status: 204,
      params: organizationParamsWith("requestId"),
      body: strict({ clientAccountId: uuid }),
      handler: async ({ params, body, session }) => {
        await requests.approve(
          { organizationId: params.organizationId, actorId: session.user.id },
          params.requestId,
          body.clientAccountId,
        );
      },
    }),
    route({
      method: "POST",
      path: "/organizations/:organizationId/access-requests/:requestId/reject",
      permission: "access_requests.review",
      status: 204,
      params: organizationParamsWith("requestId"),
      handler: async ({ params, session }) => {
        await requests.reject(
          { organizationId: params.organizationId, actorId: session.user.id },
          params.requestId,
        );
      },
    }),
  ];
}

import { z } from "zod";
import { DATA_SUBJECT_REQUEST_STATUSES, DATA_SUBJECT_REQUEST_TYPES } from "../db/enums.ts";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith } from "../http/schemas.ts";
import type { DataSubjectRequestsService } from "./data-subject-requests.service.ts";

const BASE = "/organizations/:organizationId/data-subject-requests";
const requestParams = organizationParamsWith("requestId");

export function dataSubjectRequestsRoutes(requests: DataSubjectRequestsService): Route[] {
  return [
    route({
      method: "POST",
      path: BASE,
      params: organizationParams,
      body: strict({
        type: z.enum(DATA_SUBJECT_REQUEST_TYPES),
        details: z.string().max(2000).optional().meta({
          description: "Required for correction, objection and restriction.",
        }),
      }),
      handler: ({ params, body, session }) =>
        requests.file(params.organizationId, session.user.id, body),
    }),
    route({
      method: "GET",
      path: "/me/data-subject-requests",
      handler: ({ session }) => requests.mine(session.user.id),
    }),
    route({
      method: "DELETE",
      path: "/me/data-subject-requests/:requestId",
      status: 204,
      params: z.object({ requestId: z.uuid() }),
      handler: async ({ params, session }) => {
        await requests.withdraw(session.user.id, params.requestId);
      },
    }),
    route({
      method: "GET",
      path: "/me/privacy",
      handler: ({ session }) => requests.overview(session.user.id),
    }),
    route({
      method: "POST",
      path: "/me/account-deletion",
      status: 200,
      handler: ({ session }) => requests.deleteAccount(session.user.id),
    }),
    // Needs no request nor anyone to approve it: it is the Person's own data.
    route({
      method: "GET",
      path: "/me/data",
      headers: {
        "content-disposition": 'attachment; filename="tower.json"',
        "cache-control": "private, no-store",
      },
      handler: ({ session }) => requests.own(session.user.id),
    }),
    route({
      method: "GET",
      path: BASE,
      permission: "privacy.requests",
      params: organizationParams,
      query: strict({ status: z.enum(DATA_SUBJECT_REQUEST_STATUSES).optional() }),
      handler: ({ params, query }) => requests.list(params.organizationId, query.status),
    }),
    route({
      method: "GET",
      path: `${BASE}/:requestId/export`,
      permission: "privacy.requests",
      params: requestParams,
      handler: ({ params, session }) =>
        requests.export(params.organizationId, session.user.id, params.requestId),
    }),
    route({
      method: "POST",
      path: `${BASE}/:requestId/complete`,
      status: 200,
      permission: "privacy.requests",
      params: requestParams,
      body: strict({ note: z.string().max(2000).optional() }),
      handler: ({ params, body, session }) =>
        requests.complete(params.organizationId, session.user.id, params.requestId, body.note),
    }),
    route({
      method: "POST",
      path: `${BASE}/:requestId/reject`,
      status: 204,
      permission: "privacy.requests",
      params: requestParams,
      body: strict({
        note: z.string().min(1).max(2000).meta({
          description: "Why the request is refused; shown to the person.",
        }),
      }),
      handler: async ({ params, body, session }) => {
        await requests.reject(params.organizationId, session.user.id, params.requestId, body.note);
      },
    }),
  ];
}

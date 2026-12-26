import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { isoDate, organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { RequestEvents } from "./request-events.ts";
import type { RequestsService } from "./requests.service.ts";

const createRequest = strict({
  serviceId: uuid,
  clientAccountId: uuid.meta({ description: "The Client Account that pays" }),
  items: z
    .array(strict({ catalogItemId: uuid, quantity: z.int().min(1).max(100) }))
    .max(50)
    .optional(),
  note: z.string().max(500).optional(),
  fields: z.record(z.string(), z.unknown()).optional().meta({
    description: "Values for the service's custom fields, by key",
  }),
});

const STATUSES = ["open", "delivered", "cancelled"] as const;
const BASE = "/organizations/:organizationId";
const serviceParams = organizationParamsWith("serviceId");
const requestParams = organizationParamsWith("requestId");
const encoder = new TextEncoder();

/**
 * Server-sent events: one per change to a Request of the Service, plus a ping to keep it open.
 * It ends with the access token that opened it; the client reconnects with a fresh one.
 */
function sse(
  events: RequestEvents,
  organizationId: string,
  serviceId: string,
  signal: AbortSignal,
  expiresAt: Date,
) {
  let stop = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (type: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
      const subscription = events.all().subscribe((event) => {
        if (event.organizationId === organizationId && event.serviceId === serviceId) {
          send(event.type, event);
        }
      });
      const ping = setInterval(() => send("ping", {}), 25_000);
      const end = () => {
        stop();
        controller.close();
      };
      const expiry = setTimeout(end, expiresAt.getTime() - Date.now());
      stop = () => {
        clearInterval(ping);
        clearTimeout(expiry);
        signal.removeEventListener("abort", end);
        subscription.unsubscribe();
      };
      signal.addEventListener("abort", end);
    },
    cancel: () => stop(),
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  });
}

export function requestsRoutes(requests: RequestsService, events: RequestEvents): Route[] {
  return [
    route({
      method: "GET",
      path: `${BASE}/services/:serviceId/request-states`,
      permission: "requests.view",
      params: serviceParams,
      handler: ({ params }) => requests.states(params.organizationId, params.serviceId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/services/:serviceId/request-states`,
      permission: "requests.manage",
      params: serviceParams,
      body: strict({
        names: z.array(z.string().max(40)).max(8).meta({
          description: "In order: the first is where requests start",
        }),
      }),
      handler: ({ params, body, session }) =>
        requests.setStates(params.organizationId, session.user.id, params.serviceId, body.names),
    }),
    route({
      method: "GET",
      path: `${BASE}/services/:serviceId/team`,
      permission: "requests.view",
      params: serviceParams,
      handler: ({ params }) => requests.team(params.organizationId, params.serviceId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/services/:serviceId/team`,
      permission: "requests.manage",
      params: serviceParams,
      body: strict({ personIds: z.array(uuid).max(200) }),
      handler: ({ params, body, session }) =>
        requests.setTeam(params.organizationId, session.user.id, params.serviceId, body.personIds),
    }),
    route({
      method: "POST",
      path: `${BASE}/requests`,
      params: organizationParams,
      body: createRequest,
      handler: ({ params, body, session }) =>
        requests.create(params.organizationId, session.user.id, {
          serviceId: body.serviceId,
          clientAccountId: body.clientAccountId,
          items: body.items ?? [],
          note: body.note,
          fields: body.fields ?? {},
        }),
    }),
    route({
      method: "GET",
      path: "/me/requests",
      handler: ({ session }) => requests.mine(session.user.id),
    }),
    route({
      method: "GET",
      path: `${BASE}/requests`,
      permission: "requests.view",
      params: organizationParams,
      query: strict({
        serviceId: uuid.optional(),
        status: z.enum(STATUSES).optional(),
        from: isoDate.optional(),
        to: isoDate.optional(),
      }),
      handler: ({ params, query }) =>
        requests.list(params.organizationId, {
          serviceId: query.serviceId,
          status: query.status,
          from: query.from ? new Date(query.from) : undefined,
          to: query.to ? new Date(query.to) : undefined,
        }),
    }),
    route({
      method: "GET",
      path: `${BASE}/requests/:requestId`,
      params: requestParams,
      handler: ({ params, session }) =>
        requests.getFor(params.organizationId, session.user.id, params.requestId),
    }),
    route({
      method: "POST",
      path: `${BASE}/requests/:requestId/cancel`,
      status: 200,
      params: requestParams,
      handler: ({ params, session }) =>
        requests.cancel(params.organizationId, session.user.id, params.requestId),
    }),
    route({
      method: "POST",
      path: `${BASE}/requests/:requestId/advance`,
      status: 200,
      params: requestParams,
      handler: ({ params, session }) =>
        requests.advance(params.organizationId, session.user.id, params.requestId),
    }),
    route({
      method: "GET",
      path: `${BASE}/services/:serviceId/queue`,
      params: serviceParams,
      handler: ({ params, session }) =>
        requests.queue(params.organizationId, session.user.id, params.serviceId),
    }),
    route({
      method: "GET",
      path: `${BASE}/services/:serviceId/queue/stream`,
      params: serviceParams,
      handler: async ({ params, session, identity, request }) => {
        await requests.assertCanWatch(params.organizationId, session.user.id, params.serviceId);
        return sse(
          events,
          params.organizationId,
          params.serviceId,
          request.signal,
          identity.expiresAt,
        );
      },
    }),
  ];
}

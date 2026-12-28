import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { day, isoDate, organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { BookingService } from "./booking.service.ts";

const book = strict({
  resourceId: uuid,
  clientAccountId: uuid.meta({ description: "The Client Account that pays for the reservation" }),
  startsAt: isoDate.meta({ example: "2026-12-21T15:00:00Z" }),
  endsAt: isoDate.meta({ example: "2026-12-21T16:00:00Z" }),
  seats: z.int().min(1).max(10_000).optional(),
  fields: z.record(z.string(), z.unknown()).optional().meta({
    description: "Values for the service's custom fields, by key",
  }),
});

const BASE = "/organizations/:organizationId";

export function bookingRoutes(booking: BookingService): Route[] {
  return [
    route({
      method: "POST",
      path: `${BASE}/reservations`,
      params: organizationParams,
      body: book,
      handler: ({ params, body, session }) =>
        booking.book(params.organizationId, session.user.id, {
          resourceId: body.resourceId,
          clientAccountId: body.clientAccountId,
          startsAt: new Date(body.startsAt),
          endsAt: new Date(body.endsAt),
          seats: body.seats ?? 1,
          fields: body.fields ?? {},
        }),
    }),
    route({
      method: "GET",
      path: "/me/reservations",
      handler: ({ session }) => booking.mine(session.user.id),
    }),
    route({
      method: "GET",
      path: "/me/reservable-services",
      handler: ({ session }) => booking.reservable(session.user.id),
    }),
    route({
      method: "GET",
      path: `${BASE}/services/:serviceId/availability`,
      params: organizationParamsWith("serviceId"),
      query: strict({ day }),
      handler: ({ params, query, session }) =>
        booking.availability(params.organizationId, session.user.id, params.serviceId, query.day),
    }),
    route({
      method: "GET",
      path: `${BASE}/reservations`,
      permission: "reservations.view",
      params: organizationParams,
      query: strict({
        from: isoDate.optional(),
        to: isoDate.optional(),
        serviceId: uuid.optional(),
      }),
      handler: ({ params, query }) =>
        booking.list(params.organizationId, {
          from: query.from ? new Date(query.from) : undefined,
          to: query.to ? new Date(query.to) : undefined,
          serviceId: query.serviceId,
        }),
    }),
    route({
      method: "GET",
      path: `${BASE}/reservations/:reservationId`,
      permission: "reservations.view",
      params: organizationParamsWith("reservationId"),
      handler: ({ params }) => booking.get(params.organizationId, params.reservationId),
    }),
    route({
      method: "GET",
      path: `${BASE}/resources/:resourceId/busy`,
      params: organizationParamsWith("resourceId"),
      query: strict({ from: isoDate, to: isoDate }),
      handler: ({ params, query, session }) =>
        booking.busy(
          params.organizationId,
          session.user.id,
          params.resourceId,
          new Date(query.from),
          new Date(query.to),
        ),
    }),
    route({
      method: "POST",
      path: `${BASE}/reservations/:reservationId/cancel`,
      status: 200,
      params: organizationParamsWith("reservationId"),
      handler: ({ params, session }) =>
        booking.cancel(params.organizationId, session.user.id, params.reservationId),
    }),
    route({
      method: "GET",
      path: `${BASE}/reservations/:reservationId/access-pass`,
      params: organizationParamsWith("reservationId"),
      handler: ({ params, session }) =>
        booking.issuePass(params.organizationId, session.user.id, params.reservationId),
    }),
    // Reception scans the Member's QR.
    route({
      method: "POST",
      path: `${BASE}/access-passes/validate`,
      status: 200,
      permission: "reservations.validate",
      params: organizationParams,
      body: strict({ code: z.string() }),
      handler: ({ params, body, session }) =>
        booking.validatePass(params.organizationId, session.user.id, body.code),
    }),
  ];
}

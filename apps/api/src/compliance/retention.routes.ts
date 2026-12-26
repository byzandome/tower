import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams } from "../http/schemas.ts";
import type { RetentionService } from "./retention.service.ts";

const days = (min: number, description: string) => z.int().min(min).max(3650).meta({ description });

const policy = strict({
  notificationsDays: days(30, "Days an inbox notification is kept"),
  accessRequestsDays: days(30, "Days a decided access request is kept"),
  invitationsDays: days(7, "Days an used or expired invitation is kept"),
  messagesDays: days(30, "Days the log of sent messages is kept (kind and data, never the text)"),
  bookingDetailsMonths: z.int().min(6).max(120).meta({
    description:
      "Months before the plate, notes and other details of a reservation or request are erased",
  }),
  auditMonths: z.int().min(12).max(120).nullable().meta({
    description: "Months an audit record is kept. Null keeps them forever; never less than 12",
  }),
});

const BASE = "/organizations/:organizationId/retention";

export function retentionRoutes(retention: RetentionService): Route[] {
  return [
    route({
      method: "GET",
      path: `${BASE}/policy`,
      permission: "privacy.manage",
      params: organizationParams,
      handler: ({ params }) => retention.policy(params.organizationId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/policy`,
      permission: "privacy.manage",
      params: organizationParams,
      body: policy,
      handler: ({ params, body, session }) =>
        retention.setPolicy(params.organizationId, session.user.id, body),
    }),
    // Runs the purge now. A dry run, the default, only reports what it would erase.
    route({
      method: "POST",
      path: `${BASE}/run`,
      status: 200,
      permission: "privacy.manage",
      params: organizationParams,
      body: strict({
        dryRun: z.boolean().optional().meta({
          default: true,
          description: "Only count what would be erased",
        }),
      }),
      handler: ({ params, body, session }) =>
        retention.run(
          params.organizationId,
          { kind: "person", personId: session.user.id },
          { dryRun: body.dryRun ?? true },
        ),
    }),
  ];
}

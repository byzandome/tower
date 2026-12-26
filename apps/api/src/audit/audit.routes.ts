import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams } from "../http/schemas.ts";
import type { AuditService } from "./audit.service.ts";

export function auditRoutes(audit: AuditService): Route[] {
  return [
    route({
      method: "GET",
      path: "/organizations/:organizationId/audit-records",
      permission: "audit.view",
      params: organizationParams,
      query: strict({
        limit: z.string().optional(),
        before: z
          .string()
          .optional()
          .meta({ description: "ISO date of the last item of the previous page" }),
      }),
      handler: ({ params, query }) => {
        const size = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
        const cursor = query.before ? new Date(query.before) : undefined;
        return audit.list(params.organizationId, {
          limit: size,
          before: cursor && !Number.isNaN(cursor.getTime()) ? cursor : undefined,
        });
      },
    }),
  ];
}

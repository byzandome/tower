import { z } from "zod";
import { type Route, route } from "../http/router.ts";
import type { SecurityService } from "./security.service.ts";

export function securityRoutes(security: SecurityService): Route[] {
  return [
    route({
      method: "GET",
      path: "/me/security",
      headers: { "cache-control": "private, no-store" },
      handler: ({ identity }) => security.overview(identity),
    }),
    route({
      method: "DELETE",
      path: "/me/security/sessions/:sessionId",
      status: 204,
      params: z.object({ sessionId: z.string().min(1).max(100) }),
      handler: async ({ params, identity, session }) => {
        await security.endSession(session.user.id, identity, params.sessionId);
      },
    }),
    route({
      method: "POST",
      path: "/me/security/sessions/end-others",
      status: 204,
      handler: async ({ identity, session }) => {
        await security.endOtherSessions(session.user.id, identity);
      },
    }),
  ];
}

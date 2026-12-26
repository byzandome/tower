import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams } from "../http/schemas.ts";
import type { PrivacyService } from "./privacy.service.ts";

const BASE = "/organizations/:organizationId";

export function privacyRoutes(privacy: PrivacyService): Route[] {
  return [
    route({
      method: "POST",
      path: `${BASE}/privacy-notices`,
      permission: "privacy.manage",
      params: organizationParams,
      body: strict({
        content: z.string().min(1).max(100_000).meta({
          description: "The full text of the notice (Markdown).",
        }),
      }),
      handler: ({ params, body, session }) =>
        privacy.publish(params.organizationId, session.user.id, body.content),
    }),
    route({
      method: "GET",
      path: `${BASE}/privacy-notices`,
      permission: "privacy.manage",
      params: organizationParams,
      handler: ({ params }) => privacy.list(params.organizationId),
    }),
    // For staff and Members of the Organization: the notice in force and whether they accepted it.
    route({
      method: "GET",
      path: `${BASE}/privacy-notice`,
      params: organizationParams,
      handler: ({ params, session }) => privacy.current(params.organizationId, session.user.id),
    }),
    route({
      method: "POST",
      path: `${BASE}/privacy-notice/accept`,
      status: 204,
      params: organizationParams,
      body: strict({
        version: z.int().min(1).meta({
          description: "The version being accepted; must be the current one.",
        }),
      }),
      handler: async ({ params, body, session }) => {
        await privacy.accept(params.organizationId, session.user.id, body.version);
      },
    }),
    // What the signed-in Person still has to accept, across their Organizations.
    route({
      method: "GET",
      path: "/me/pending-consents",
      handler: ({ session }) => privacy.pending(session.user.id),
    }),
  ];
}

import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams, uuid } from "../http/schemas.ts";
import type { InvitationsService } from "./invitations.service.ts";

export function invitationsRoutes(invitations: InvitationsService): Route[] {
  return [
    route({
      method: "POST",
      path: "/organizations/:organizationId/invitations",
      permission: "people.invite",
      params: organizationParams,
      body: strict({ email: z.email(), roleId: uuid }),
      handler: ({ params, body, session }) =>
        invitations.invite({
          organizationId: params.organizationId,
          email: body.email,
          roleId: body.roleId,
          invitedBy: session.user.id,
        }),
    }),
    // Needs a Keycloak account with the invited email; the first acceptance creates the Person.
    route({
      method: "POST",
      path: "/invitations/accept",
      identityOnly: true,
      rateLimit: [{ name: "invitations-accept", limit: 20, windowSeconds: 600 }],
      body: strict({ token: z.string() }),
      handler: ({ body, identity }) => invitations.accept(identity, body.token),
    }),
  ];
}

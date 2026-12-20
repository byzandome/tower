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
    // For someone without an account: the invitation token proves control of the email.
    route({
      method: "POST",
      path: "/invitations/accept",
      anonymous: true,
      rateLimit: [{ name: "invitations-accept", limit: 20, windowSeconds: 600 }],
      body: strict({
        token: z.string(),
        name: z.string().min(1).max(120),
        password: z.string().min(12).max(128),
      }),
      handler: ({ body }) => invitations.acceptAsNewPerson(body),
    }),
    // For someone already signed in whose email matches the invitation.
    route({
      method: "POST",
      path: "/invitations/join",
      body: strict({ token: z.string() }),
      handler: ({ body, session }) =>
        invitations.acceptAsSignedIn({
          token: body.token,
          personId: session.user.id,
          personEmail: session.user.email,
        }),
    }),
  ];
}

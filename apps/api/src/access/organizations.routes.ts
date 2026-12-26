import { z } from "zod";
import { LOCALES } from "../i18n/i18n.ts";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams } from "../http/schemas.ts";
import type { OrganizationsService } from "./organizations.service.ts";

export function organizationsRoutes(organizations: OrganizationsService): Route[] {
  return [
    // The language of invitations and other messages to people without an account.
    route({
      method: "PUT",
      path: "/organizations/:organizationId/locale",
      permission: "organization.update",
      params: organizationParams,
      body: strict({ locale: z.enum(LOCALES) }),
      handler: ({ params, body, session }) =>
        organizations.setDefaultLocale(params.organizationId, session.user.id, body.locale),
    }),
  ];
}

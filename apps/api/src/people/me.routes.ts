import { z } from "zod";
import { LOCALES } from "../i18n/i18n.ts";
import { type Route, route, strict } from "../http/router.ts";
import type { PeopleService } from "./people.service.ts";

export function meRoutes(people: PeopleService): Route[] {
  return [
    route({ method: "GET", path: "/me", handler: ({ session }) => people.me(session.user.id) }),
    route({
      method: "GET",
      path: "/me/organizations",
      handler: ({ session }) => people.organizations(session.user.id),
    }),
    // Apps call this when the person changes the language, and adopt `locale` of `GET /me` at sign-in.
    route({
      method: "PUT",
      path: "/me/locale",
      body: strict({ locale: z.enum(LOCALES) }),
      handler: ({ body, session }) => people.setLocale(session.user.id, body.locale),
    }),
  ];
}

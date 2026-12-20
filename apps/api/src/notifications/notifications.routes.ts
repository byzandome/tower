import { z } from "zod";
import { PUSH_PLATFORMS } from "../db/enums.ts";
import { type Route, route, strict } from "../http/router.ts";
import { isoDate, uuid } from "../http/schemas.ts";
import { LOCALES } from "../i18n/i18n.ts";
import type { NotificationsService } from "./notifications.service.ts";

export function notificationsRoutes(notifications: NotificationsService): Route[] {
  return [
    route({
      method: "GET",
      path: "/me/notifications",
      query: strict({
        unread: z
          .string()
          .optional()
          .transform((value) => value === "true")
          .meta({ default: false }),
        limit: z.coerce.number().int().min(1).max(100).optional().meta({ default: 30 }),
        before: isoDate
          .optional()
          .meta({ description: "createdAt of the last item of the previous page" }),
      }),
      handler: ({ query, session }) =>
        notifications.inbox(session.user.id, {
          unreadOnly: query.unread ?? false,
          limit: query.limit ?? 30,
          before: query.before ? new Date(query.before) : undefined,
        }),
    }),
    route({
      method: "GET",
      path: "/me/notifications/unread-count",
      handler: ({ session }) => notifications.unreadCount(session.user.id),
    }),
    route({
      method: "POST",
      path: "/me/notifications/read-all",
      status: 200,
      handler: ({ session }) => notifications.markAllRead(session.user.id),
    }),
    route({
      method: "POST",
      path: "/me/notifications/:id/read",
      status: 200,
      params: z.object({ id: uuid }),
      handler: ({ params, session }) => notifications.markRead(session.user.id, params.id),
    }),
    route({
      method: "PUT",
      path: "/me/devices",
      body: strict({
        platform: z.enum(PUSH_PLATFORMS),
        token: z.string().min(8).max(512),
        locale: z.enum(LOCALES).optional().meta({
          description: "The language the app shows now. Defaults to the language of the account",
        }),
      }),
      handler: ({ body, session }) =>
        notifications.registerDevice(session.user.id, body.platform, body.token, body.locale),
    }),
    route({
      method: "DELETE",
      path: "/me/devices/:token",
      status: 204,
      params: z.object({ token: z.string() }),
      handler: async ({ params, session }) => {
        await notifications.removeDevice(session.user.id, params.token);
      },
    }),
    route({
      method: "GET",
      path: "/me/notification-preferences",
      handler: ({ session }) => notifications.preferences(session.user.id),
    }),
    route({
      method: "PUT",
      path: "/me/notification-preferences",
      body: strict({ push: z.boolean(), email: z.boolean() }),
      handler: ({ body, session }) => notifications.setPreferences(session.user.id, body),
    }),
  ];
}

import { z } from "zod";
import { actor, type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { NewsService } from "./news.service.ts";

const news = strict({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(20_000),
  buildingId: uuid.nullable().optional().meta({
    description: "Leave out for every building of the organization",
  }),
  pinned: z.boolean().optional(),
});

const BASE = "/organizations/:organizationId/news";
const postParams = organizationParamsWith("postId");

export function newsRoutes(service: NewsService): Route[] {
  return [
    route({
      method: "POST",
      path: BASE,
      permission: "content.manage",
      params: organizationParams,
      body: news,
      handler: ({ params, body, session }) => service.create(actor(params, session), body),
    }),
    route({
      method: "GET",
      path: BASE,
      permission: "content.manage",
      params: organizationParams,
      handler: ({ params }) => service.list(params.organizationId),
    }),
    route({
      method: "GET",
      path: `${BASE}/:postId`,
      permission: "content.manage",
      params: postParams,
      handler: ({ params }) =>
        service.get({ organizationId: params.organizationId }, params.postId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:postId`,
      permission: "content.manage",
      params: postParams,
      body: news,
      handler: ({ params, body, session }) =>
        service.update(actor(params, session), params.postId, body),
    }),
    route({
      method: "POST",
      path: `${BASE}/:postId/publish`,
      status: 200,
      permission: "content.manage",
      params: postParams,
      handler: ({ params, session }) => service.publish(actor(params, session), params.postId),
    }),
    route({
      method: "POST",
      path: `${BASE}/:postId/archive`,
      status: 200,
      permission: "content.manage",
      params: postParams,
      handler: ({ params, session }) => service.archive(actor(params, session), params.postId),
    }),
    route({
      method: "GET",
      path: "/me/news",
      handler: ({ session }) => service.forPerson(session.user.id),
    }),
  ];
}

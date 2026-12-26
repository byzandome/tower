import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import { PERMISSIONS } from "./permissions.ts";
import type { RolesService } from "./roles.service.ts";

const role = strict({
  name: z.string().min(1).max(60),
  permissions: z
    .array(z.string())
    .max(PERMISSIONS.length)
    .meta({ description: "Keys from GET /permissions" }),
});

export function rolesRoutes(roles: RolesService): Route[] {
  const scope = (organizationId: string, actorId: string) => ({ organizationId, actorId });
  return [
    // The fixed catalog Organizations combine into Roles.
    route({ method: "GET", path: "/permissions", handler: () => PERMISSIONS }),
    route({
      method: "GET",
      path: "/organizations/:organizationId/roles",
      permission: "roles.manage",
      params: organizationParams,
      handler: ({ params }) => roles.list(params.organizationId),
    }),
    route({
      method: "POST",
      path: "/organizations/:organizationId/roles",
      permission: "roles.manage",
      params: organizationParams,
      body: role,
      handler: ({ params, body, session }) =>
        roles.create(scope(params.organizationId, session.user.id), body),
    }),
    route({
      method: "PUT",
      path: "/organizations/:organizationId/roles/:roleId",
      permission: "roles.manage",
      params: organizationParamsWith("roleId"),
      body: role,
      handler: ({ params, body, session }) =>
        roles.update(scope(params.organizationId, session.user.id), params.roleId, body),
    }),
    route({
      method: "DELETE",
      path: "/organizations/:organizationId/roles/:roleId",
      permission: "roles.manage",
      status: 204,
      params: organizationParamsWith("roleId"),
      handler: async ({ params, session }) => {
        await roles.remove(scope(params.organizationId, session.user.id), params.roleId);
      },
    }),
    route({
      method: "GET",
      path: "/organizations/:organizationId/members",
      permission: "people.view",
      params: organizationParams,
      handler: ({ params }) => roles.members(params.organizationId),
    }),
    route({
      method: "PUT",
      path: "/organizations/:organizationId/members/:personId/role",
      permission: "roles.manage",
      status: 204,
      params: organizationParamsWith("personId"),
      body: strict({ roleId: uuid }),
      handler: async ({ params, body, session }) => {
        await roles.assign(
          scope(params.organizationId, session.user.id),
          params.personId,
          body.roleId,
        );
      },
    }),
  ];
}

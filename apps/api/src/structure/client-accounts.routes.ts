import { z } from "zod";
import { CLIENT_ACCOUNT_KINDS } from "../db/enums.ts";
import { actor, type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { ClientAccountsService } from "./client-accounts.service.ts";

const BASE = "/organizations/:organizationId/client-accounts";
const accountParams = organizationParamsWith("clientAccountId");

export function clientAccountsRoutes(accounts: ClientAccountsService): Route[] {
  return [
    route({
      method: "POST",
      path: BASE,
      permission: "client_accounts.manage",
      params: organizationParams,
      body: strict({ name: z.string().min(1).max(120), kind: z.enum(CLIENT_ACCOUNT_KINDS) }),
      handler: ({ params, body, session }) => accounts.create(actor(params, session), body),
    }),
    route({
      method: "GET",
      path: BASE,
      permission: "client_accounts.view",
      params: organizationParams,
      handler: ({ params }) => accounts.list(params.organizationId),
    }),
    // The Account Owner reads their own account, so the service checks who asks.
    route({
      method: "GET",
      path: `${BASE}/:clientAccountId`,
      params: accountParams,
      handler: ({ params, session }) =>
        accounts.read(actor(params, session), params.clientAccountId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:clientAccountId/buildings`,
      permission: "client_accounts.manage",
      params: accountParams,
      body: strict({ buildingIds: z.array(uuid).max(200) }),
      handler: ({ params, body, session }) =>
        accounts.setBuildings(actor(params, session), params.clientAccountId, body.buildingIds),
    }),
    // Staff choose the first Account Owner; from then on only the owner hands the account over.
    route({
      method: "PUT",
      path: `${BASE}/:clientAccountId/owner`,
      params: accountParams,
      body: strict({ personId: uuid }),
      handler: ({ params, body, session }) =>
        accounts.setOwner(actor(params, session), params.clientAccountId, body.personId),
    }),
    // The Account Owner invites their own Members; Organization administrators may too.
    route({
      method: "POST",
      path: `${BASE}/:clientAccountId/invitations`,
      params: accountParams,
      body: strict({ email: z.email() }),
      handler: ({ params, body, session }) =>
        accounts.invite(actor(params, session), params.clientAccountId, body.email),
    }),
    route({
      method: "DELETE",
      path: `${BASE}/:clientAccountId/members/:personId`,
      status: 204,
      params: z.object({ organizationId: uuid, clientAccountId: uuid, personId: uuid }),
      handler: async ({ params, session }) => {
        await accounts.removeMember(
          actor(params, session),
          params.clientAccountId,
          params.personId,
        );
      },
    }),
  ];
}

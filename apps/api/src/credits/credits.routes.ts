import { z } from "zod";
import { type Route, route, strict } from "../http/router.ts";
import { isoDate, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { CreditsService } from "./credits.service.ts";

const LIMIT = 1_000_000;
const BASE = "/organizations/:organizationId/client-accounts/:clientAccountId/wallet";
const walletParams = organizationParamsWith("clientAccountId");
const STATUSES = ["pending", "approved", "rejected"] as const;

export function creditsRoutes(credits: CreditsService): Route[] {
  return [
    route({
      method: "GET",
      path: BASE,
      params: walletParams,
      handler: ({ params, session }) =>
        credits.wallet(params.organizationId, params.clientAccountId, session.user.id),
    }),
    route({
      method: "GET",
      path: `${BASE}/entries`,
      params: walletParams,
      query: strict({
        limit: z.coerce.number().int().min(1).max(200).optional().meta({ default: 50 }),
        before: isoDate
          .optional()
          .meta({ description: "createdAt of the last entry of the previous page" }),
      }),
      handler: ({ params, query, session }) =>
        credits.entries(params.organizationId, params.clientAccountId, session.user.id, {
          limit: query.limit ?? 50,
          before: query.before ? new Date(query.before) : undefined,
        }),
    }),
    route({
      method: "POST",
      path: `${BASE}/adjustments`,
      permission: "credits.manage",
      params: walletParams,
      body: strict({
        amount: z.int().min(-LIMIT).max(LIMIT).meta({
          description: "Positive adds Credits, negative removes them",
        }),
        note: z.string().max(500),
      }),
      handler: ({ params, body, session }) =>
        credits.adjust(params.organizationId, params.clientAccountId, session.user.id, body),
    }),
    route({
      method: "PUT",
      path: `${BASE}/recharge`,
      permission: "credits.manage",
      params: walletParams,
      body: strict({
        monthlyCredits: z.int().min(0).max(LIMIT).meta({
          description: "Credits added every month. 0 turns it off",
        }),
      }),
      handler: ({ params, body, session }) =>
        credits.setRecharge(
          params.organizationId,
          params.clientAccountId,
          session.user.id,
          body.monthlyCredits,
        ),
    }),
    route({
      method: "GET",
      path: `${BASE}/allocations`,
      params: walletParams,
      handler: ({ params, session }) =>
        credits.listAllocations(params.organizationId, params.clientAccountId, session.user.id),
    }),
    route({
      method: "PUT",
      path: `${BASE}/allocations/:personId`,
      params: z.object({ organizationId: uuid, clientAccountId: uuid, personId: uuid }),
      body: strict({
        monthlyLimit: z.int().min(0).max(LIMIT).nullable().meta({
          description: "Credits per month. Null removes it",
        }),
      }),
      handler: ({ params, body, session }) =>
        credits.setAllocation(
          params.organizationId,
          params.clientAccountId,
          session.user.id,
          params.personId,
          body.monthlyLimit,
        ),
    }),
    route({
      method: "POST",
      path: `${BASE}/credit-requests`,
      params: walletParams,
      body: strict({
        amount: z.int().min(1).max(LIMIT),
        reason: z.string().max(500).optional(),
      }),
      handler: ({ params, body, session }) =>
        credits.requestCredits(
          params.organizationId,
          params.clientAccountId,
          session.user.id,
          body,
        ),
    }),
    route({
      method: "GET",
      path: `${BASE}/credit-requests`,
      params: walletParams,
      query: strict({ status: z.enum(STATUSES).optional() }),
      handler: ({ params, query, session }) =>
        credits.listRequests(
          params.organizationId,
          params.clientAccountId,
          session.user.id,
          query.status,
        ),
    }),
    ...(["approve", "reject"] as const).map((action) =>
      route({
        method: "POST",
        path: `${BASE}/credit-requests/:requestId/${action}`,
        status: 200,
        params: z.object({ organizationId: uuid, clientAccountId: uuid, requestId: uuid }),
        handler: ({ params, session }) =>
          credits.decide(
            params.organizationId,
            params.clientAccountId,
            session.user.id,
            params.requestId,
            action === "approve" ? "approved" : "rejected",
          ),
      }),
    ),
  ];
}

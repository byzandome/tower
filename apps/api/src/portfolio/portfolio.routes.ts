import { z } from "zod";
import { EXPENSE_KINDS, LEASE_STATES, UNIT_KINDS } from "../db/enums.ts";
import { actor, type Route, route, strict } from "../http/router.ts";
import { day, organizationParams, queryBoolean, queryInt, uuid } from "../http/schemas.ts";
import { csv } from "../reports/reports.routes.ts";
import {
  EXPENSE_SORTS,
  LEASE_SORTS,
  MAX_ROWS,
  type PortfolioService,
  RESERVATION_SORTS,
  RESERVATION_STATES,
  ROWS,
  UNIT_SORTS,
} from "./portfolio.service.ts";

const BASE = "/organizations/:organizationId/portfolio";

const rows = <const Column extends string>(columns: readonly Column[]) => ({
  q: z.string().trim().max(100).optional().meta({ description: "Text to look for in the row" }),
  buildingId: uuid.optional(),
  sort: z
    .enum(columns.flatMap((column) => [column, `-${column}` as const]))
    .optional()
    .meta({ description: "A column, or -column from the last to the first" }),
  offset: queryInt.min(0).max(1_000_000).optional().meta({ description: "Rows to skip" }),
  limit: queryInt
    .min(1)
    .max(MAX_ROWS)
    .optional()
    .meta({ description: `Rows to bring, ${ROWS} if absent` }),
});

const expensesQuery = strict({
  ...rows(EXPENSE_SORTS),
  unitId: uuid.optional(),
  kind: z.enum(EXPENSE_KINDS).optional(),
  from: day.optional(),
  to: day.optional(),
  paid: queryBoolean.optional(),
  borneBy: z.enum(["owner", "lessee"]).optional(),
});

/** The tables and the summary of administration. */
export function portfolioRoutes(portfolio: PortfolioService): Route[] {
  return [
    route({
      method: "GET",
      path: `${BASE}/summary`,
      permission: "units.view",
      params: organizationParams,
      handler: ({ params, session }) => portfolio.summary(actor(params, session)),
    }),
    route({
      method: "GET",
      path: `${BASE}/buildings`,
      permission: "units.view",
      params: organizationParams,
      handler: ({ params, session }) => portfolio.buildings(actor(params, session)),
    }),
    route({
      method: "GET",
      path: `${BASE}/units`,
      permission: "units.view",
      params: organizationParams,
      query: strict({
        ...rows(UNIT_SORTS),
        kind: z.enum(UNIT_KINDS).optional(),
        state: z.enum(["leased", "vacant", "sold"]).optional(),
      }),
      handler: ({ params, query, session }) => portfolio.units(actor(params, session), query),
    }),
    route({
      method: "GET",
      path: `${BASE}/leases`,
      permission: "leases.view",
      params: organizationParams,
      query: strict({
        ...rows(LEASE_SORTS),
        state: z.enum(LEASE_STATES).optional(),
        endsWithinDays: queryInt.min(0).max(3650).optional(),
        joined: queryBoolean.optional(),
      }),
      handler: ({ params, query, session }) => portfolio.leases(actor(params, session), query),
    }),
    route({
      method: "GET",
      path: `${BASE}/reservations`,
      permission: "reservations.view",
      params: organizationParams,
      query: strict({
        ...rows(RESERVATION_SORTS),
        serviceId: uuid.optional(),
        state: z.enum(RESERVATION_STATES).optional(),
        from: day.optional(),
        to: day.optional(),
      }),
      handler: ({ params, query, session }) =>
        portfolio.reservations(actor(params, session), query),
    }),
    route({
      method: "GET",
      path: `${BASE}/expenses`,
      permission: "expenses.view",
      params: organizationParams,
      query: expensesQuery,
      handler: ({ params, query, session }) => portfolio.expenses(actor(params, session), query),
    }),
    route({
      method: "GET",
      path: `${BASE}/expenses.csv`,
      permission: "expenses.view",
      headers: csv("expenses"),
      params: organizationParams,
      query: expensesQuery,
      handler: ({ params, query, session }) => portfolio.expensesCsv(actor(params, session), query),
    }),
  ];
}

import { type Route, route, strict } from "../http/router.ts";
import { day, isoDate, organizationParams, uuid } from "../http/schemas.ts";
import type { ReportsService } from "./reports.service.ts";

const range = strict({
  from: isoDate.meta({ example: "2026-12-01T00:00:00Z", description: "Included" }),
  to: isoDate.meta({ example: "2027-01-01T00:00:00Z", description: "Not included" }),
});
const serviceRange = strict({ ...range.shape, serviceId: uuid.optional() });

const dates = (q: { from: string; to: string }) => ({ from: new Date(q.from), to: new Date(q.to) });
const BASE = "/organizations/:organizationId/reports";
const csv = (name: string) => ({
  "content-type": "text/csv; charset=utf-8",
  "content-disposition": `attachment; filename="${name}.csv"`,
});

export function reportsRoutes(reports: ReportsService): Route[] {
  return [
    route({
      method: "GET",
      path: `${BASE}/dashboard`,
      permission: "reports.view",
      params: organizationParams,
      query: range,
      handler: ({ params, query }) => reports.dashboard(params.organizationId, dates(query)),
    }),
    route({
      method: "GET",
      path: `${BASE}/reservations.csv`,
      permission: "reports.view",
      headers: csv("reservations"),
      params: organizationParams,
      query: serviceRange,
      handler: ({ params, query }) =>
        reports.reservationsCsv(params.organizationId, dates(query), query.serviceId),
    }),
    route({
      method: "GET",
      path: `${BASE}/charges.csv`,
      permission: "reports.view",
      headers: csv("charges"),
      params: organizationParams,
      query: range,
      handler: ({ params, query }) => reports.chargesCsv(params.organizationId, dates(query)),
    }),
    route({
      method: "GET",
      path: `${BASE}/expenses.csv`,
      permission: "expenses.view",
      headers: csv("expenses"),
      params: organizationParams,
      query: strict({
        from: day.meta({ description: "Included" }),
        to: day.meta({ description: "Included" }),
        buildingId: uuid.optional(),
      }),
      handler: ({ params, query }) => reports.expensesCsv(params.organizationId, query),
    }),
    route({
      method: "GET",
      path: `${BASE}/requests.csv`,
      permission: "reports.view",
      headers: csv("requests"),
      params: organizationParams,
      query: serviceRange,
      handler: ({ params, query }) =>
        reports.requestsCsv(params.organizationId, dates(query), query.serviceId),
    }),
    route({
      method: "GET",
      path: `${BASE}/audit.csv`,
      permission: "audit.view",
      headers: csv("audit"),
      params: organizationParams,
      query: range,
      handler: ({ params, query }) => reports.auditCsv(params.organizationId, dates(query)),
    }),
  ];
}

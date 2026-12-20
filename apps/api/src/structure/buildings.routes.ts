import { z } from "zod";
import { BUILDING_TYPES } from "../db/enums.ts";
import { actor, type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { BuildingsService } from "./buildings.service.ts";
import { CLOCK_TIME } from "./time.ts";

const createBuilding = strict({
  name: z.string().min(1).max(120),
  type: z.enum(BUILDING_TYPES),
  timeZone: z.string().meta({ example: "America/Mexico_City" }),
});

const openingHours = strict({
  days: z
    .array(
      strict({
        weekday: z.int().min(0).max(6).meta({ description: "0 is Sunday" }),
        opensAt: z.string().regex(CLOCK_TIME).meta({ example: "08:00" }),
        closesAt: z.string().regex(CLOCK_TIME).meta({ example: "19:00" }),
      }),
    )
    .max(7),
});

const closure = strict({
  day: z.string().meta({ example: "2026-12-25" }),
  reason: z.string().max(200).optional(),
});

const floor = strict({
  name: z.string().min(1).max(60),
  level: z
    .int()
    .min(-20)
    .max(200)
    .meta({ description: "0 is the ground floor, negative is underground" }),
});

const BASE = "/organizations/:organizationId/buildings";
const buildingParams = organizationParamsWith("buildingId");

export function buildingsRoutes(buildings: BuildingsService): Route[] {
  return [
    route({
      method: "POST",
      path: BASE,
      permission: "buildings.manage",
      params: organizationParams,
      body: createBuilding,
      handler: ({ params, body, session }) => buildings.create(actor(params, session), body),
    }),
    route({
      method: "GET",
      path: BASE,
      permission: "buildings.view",
      params: organizationParams,
      handler: ({ params }) => buildings.list(params.organizationId),
    }),
    route({
      method: "GET",
      path: `${BASE}/:buildingId`,
      permission: "buildings.view",
      params: buildingParams,
      handler: ({ params }) => buildings.get(params.organizationId, params.buildingId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:buildingId/opening-hours`,
      permission: "buildings.manage",
      params: buildingParams,
      body: openingHours,
      handler: ({ params, body, session }) =>
        buildings.setOpeningHours(actor(params, session), params.buildingId, body.days),
    }),
    route({
      method: "POST",
      path: `${BASE}/:buildingId/closures`,
      permission: "buildings.manage",
      params: buildingParams,
      body: closure,
      handler: ({ params, body, session }) =>
        buildings.addClosure(actor(params, session), params.buildingId, body),
    }),
    route({
      method: "DELETE",
      path: `${BASE}/:buildingId/closures/:closureId`,
      permission: "buildings.manage",
      status: 204,
      params: z.object({ organizationId: uuid, buildingId: uuid, closureId: uuid }),
      handler: async ({ params, session }) => {
        await buildings.removeClosure(actor(params, session), params.buildingId, params.closureId);
      },
    }),
    route({
      method: "POST",
      path: `${BASE}/:buildingId/floors`,
      permission: "buildings.manage",
      params: buildingParams,
      body: floor,
      handler: ({ params, body, session }) =>
        buildings.addFloor(actor(params, session), params.buildingId, body),
    }),
  ];
}

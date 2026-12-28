import { z } from "zod";
import { CUSTOM_FIELD_TYPES } from "../db/enums.ts";
import { actor, type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import type { CatalogService } from "./catalog.service.ts";

const int = (min: number, max: number) => z.int().min(min).max(max);
const name = z.string().min(1).max(120);

const bookingRules = strict({
  slotMinutes: int(5, 1440).meta({ description: "Length of one slot" }),
  pricePerSlotCents: int(0, 10_000_000).optional().meta({
    description: "Price of one slot in euro cents. Omit when it is reserved but not paid",
  }),
  minSlots: int(1, 1000),
  maxSlots: int(1, 1000),
  advanceDays: int(0, 730).meta({ description: "How far ahead a reservation may start, in days" }),
  leadMinutes: int(0, 100_000).meta({
    description: "Closest to now a reservation may start, in minutes",
  }),
  bufferMinutes: int(0, 1440).meta({
    description: "Free time kept after each reservation of a resource",
  }),
});

const serviceShape = {
  name,
  description: z.string().max(2000).optional(),
  reservable: z.boolean(),
  requestable: z.boolean(),
  active: z.boolean().optional(),
  booking: bookingRules.optional().meta({ description: "Required when reservable" }),
};
const service = strict(serviceShape);
const resourceShape = {
  name,
  capacity: int(1, 10_000).meta({ description: "1 is exclusive; more is shared seats" }),
};
const resource = strict(resourceShape);
const createService = strict({
  ...serviceShape,
  buildingId: uuid,
  resources: z.array(resource).max(50).optional().meta({
    description: "What can be reserved, created together with the service",
  }),
});
const updateResource = strict({ ...resourceShape, active: z.boolean() });

const item = strict({
  name,
  description: z.string().max(2000).optional(),
  priceCents: int(0, 10_000_000).optional().meta({
    description: "Price in euro cents. Omit when it is free",
  }),
  dailyStock: int(0, 100_000)
    .nullable()
    .optional()
    .meta({ description: "Omit or null for unlimited stock" }),
  active: z.boolean().optional(),
});

const cancellationPolicy = strict({
  tiers: z
    .array(
      strict({
        hoursBefore: int(0, 8760).meta({ description: "Cancel at least this many hours ahead…" }),
        refundPercent: int(0, 100).meta({
          description: "…to get this percentage of the price back",
        }),
      }),
    )
    .max(20),
});

const customFields = strict({
  fields: z
    .array(
      strict({
        key: z
          .string()
          .regex(/^[a-z][a-z0-9_]{0,39}$/)
          .meta({ example: "licence_plate" }),
        label: name,
        type: z.enum(CUSTOM_FIELD_TYPES),
        required: z.boolean().optional(),
        options: z.array(z.string().max(80)).max(50).optional(),
      }),
    )
    .max(30),
});

const BASE = "/organizations/:organizationId/services";
const serviceParams = organizationParamsWith("serviceId");

export function catalogRoutes(catalog: CatalogService): Route[] {
  return [
    route({
      method: "POST",
      path: BASE,
      permission: "catalog.manage",
      params: organizationParams,
      body: createService,
      handler: ({ params, body, session }) => {
        const { buildingId, resources, ...input } = body;
        return catalog.createService(actor(params, session), buildingId, input, resources);
      },
    }),
    route({
      method: "GET",
      path: BASE,
      permission: "catalog.view",
      params: organizationParams,
      query: strict({ buildingId: uuid.optional() }),
      handler: ({ params, query }) => catalog.listServices(params.organizationId, query.buildingId),
    }),
    route({
      method: "GET",
      path: `${BASE}/:serviceId`,
      permission: "catalog.view",
      params: serviceParams,
      handler: ({ params }) => catalog.getService(params.organizationId, params.serviceId),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:serviceId`,
      permission: "catalog.manage",
      params: serviceParams,
      body: service,
      handler: ({ params, body, session }) =>
        catalog.updateService(actor(params, session), params.serviceId, body),
    }),
    route({
      method: "POST",
      path: `${BASE}/:serviceId/resources`,
      permission: "catalog.manage",
      params: serviceParams,
      body: resource,
      handler: ({ params, body, session }) =>
        catalog.addResource(actor(params, session), params.serviceId, body),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:serviceId/resources/:resourceId`,
      permission: "catalog.manage",
      params: z.object({ organizationId: uuid, serviceId: uuid, resourceId: uuid }),
      body: updateResource,
      handler: ({ params, body, session }) =>
        catalog.updateResource(actor(params, session), params.serviceId, params.resourceId, body),
    }),
    route({
      method: "POST",
      path: `${BASE}/:serviceId/items`,
      permission: "catalog.manage",
      params: serviceParams,
      body: item,
      handler: ({ params, body, session }) =>
        catalog.addItem(actor(params, session), params.serviceId, body),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:serviceId/items/:itemId`,
      permission: "catalog.manage",
      params: z.object({ organizationId: uuid, serviceId: uuid, itemId: uuid }),
      body: item,
      handler: ({ params, body, session }) =>
        catalog.updateItem(actor(params, session), params.serviceId, params.itemId, body),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:serviceId/cancellation-policy`,
      permission: "catalog.manage",
      params: serviceParams,
      body: cancellationPolicy,
      handler: ({ params, body, session }) =>
        catalog.setCancellationPolicy(actor(params, session), params.serviceId, body.tiers),
    }),
    route({
      method: "PUT",
      path: `${BASE}/:serviceId/custom-fields`,
      permission: "catalog.manage",
      params: serviceParams,
      body: customFields,
      handler: ({ params, body, session }) =>
        catalog.setCustomFields(actor(params, session), params.serviceId, body.fields),
    }),
  ];
}

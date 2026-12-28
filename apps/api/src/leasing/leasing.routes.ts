import { z } from "zod";
import { LEASE_KINDS, LEASE_STATES, UNIT_KINDS } from "../db/enums.ts";
import { actor, type Route, route, strict } from "../http/router.ts";
import { organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import { isRealDay } from "../structure/time.ts";
import type { LeasesService } from "./leases.service.ts";
import type { UnitsService } from "./units.service.ts";

const day = z
  .string()
  .refine(isRealDay, { message: "must be a real day, YYYY-MM-DD" })
  .meta({ example: "2027-01-31" });
const cents = z.int().min(0).max(1_000_000_000);

const person = strict({ name: z.string().trim().min(1).max(60), email: z.email() });

const unitShape = {
  name: z.string().trim().min(1).max(60).meta({ example: "3º B" }),
  kind: z.enum(UNIT_KINDS),
  floorId: uuid.nullable().optional(),
  cadastralReference: z
    .string()
    .regex(/^[0-9A-Z]{20}$/)
    .nullable()
    .optional()
    .meta({ description: "The 20 characters of the Spanish land registry (Catastro)" }),
};

const terms = {
  kind: z.enum(LEASE_KINDS),
  endsOn: day.nullable().optional().meta({
    description: "The agreed end. The lease goes on after it until it is ended",
  }),
  rentCents: cents.meta({ description: "Monthly rent in euro cents" }),
  depositCents: cents.optional().meta({ description: "Deposit (fianza) in euro cents" }),
};

const createLease = strict({
  ...terms,
  startsOn: day,
  lesseeAccountId: uuid.optional().meta({ description: "An existing client account" }),
  lessee: person
    .optional()
    .meta({ description: "A new lessee: gets an account and an invitation to administer it" }),
});

const ORGANIZATION = "/organizations/:organizationId";
const unitParams = organizationParamsWith("unitId");
const leaseParams = organizationParamsWith("leaseId");

export function leasingRoutes(units: UnitsService, leases: LeasesService): Route[] {
  return [
    route({
      method: "POST",
      path: `${ORGANIZATION}/units`,
      permission: "units.manage",
      params: organizationParams,
      body: strict({ ...unitShape, buildingId: uuid }),
      handler: ({ params, body, session }) => {
        const { buildingId, ...input } = body;
        return units.create(actor(params, session), buildingId, input);
      },
    }),
    route({
      method: "GET",
      path: `${ORGANIZATION}/units`,
      permission: "units.view",
      params: organizationParams,
      query: strict({ buildingId: uuid.optional() }),
      handler: ({ params, query }) => units.list(params.organizationId, query.buildingId),
    }),
    route({
      method: "GET",
      path: `${ORGANIZATION}/units/:unitId`,
      permission: "units.view",
      params: unitParams,
      handler: ({ params }) => units.get(params.organizationId, params.unitId),
    }),
    route({
      method: "PUT",
      path: `${ORGANIZATION}/units/:unitId`,
      permission: "units.manage",
      params: unitParams,
      body: strict(unitShape),
      handler: ({ params, body, session }) =>
        units.update(actor(params, session), params.unitId, body),
    }),
    route({
      method: "PUT",
      path: `${ORGANIZATION}/units/:unitId/owner`,
      permission: "units.manage",
      params: unitParams,
      body: z.union([
        strict({
          ownerAccountId: uuid.nullable().meta({ description: "Null is the organization itself" }),
        }),
        strict({ buyer: person }).meta({
          description: "Someone new: gets an account and an invitation",
        }),
      ]),
      handler: ({ params, body, session }) =>
        units.setOwner(
          actor(params, session),
          params.unitId,
          "buyer" in body ? body.buyer : body.ownerAccountId,
        ),
    }),
    route({
      method: "POST",
      path: `${ORGANIZATION}/units/:unitId/owner/invitations`,
      permission: "units.manage",
      params: unitParams,
      body: strict({ email: z.email() }),
      handler: ({ params, body, session }) =>
        units.inviteOwner(actor(params, session), params.unitId, body.email),
    }),
    route({
      method: "GET",
      path: "/me/units",
      handler: ({ session }) => units.mine(session.user.id),
    }),

    // Staff lease out the Organization's Units and each owner their own, so these four have no
    // `permission`: the service checks which side the caller is on.
    route({
      method: "POST",
      path: `${ORGANIZATION}/units/:unitId/leases`,
      params: unitParams,
      body: createLease,
      handler: ({ params, body, session }) =>
        leases.create(actor(params, session), params.unitId, body),
    }),
    route({
      method: "PUT",
      path: `${ORGANIZATION}/leases/:leaseId`,
      params: leaseParams,
      body: strict(terms),
      handler: ({ params, body, session }) =>
        leases.update(actor(params, session), params.leaseId, body),
    }),
    route({
      method: "POST",
      path: `${ORGANIZATION}/leases/:leaseId/end`,
      status: 200,
      params: leaseParams,
      body: strict({ endedOn: day.meta({ description: "The last day, included" }) }),
      handler: ({ params, body, session }) =>
        leases.end(actor(params, session), params.leaseId, body.endedOn),
    }),
    route({
      method: "POST",
      path: `${ORGANIZATION}/leases/:leaseId/invitations`,
      params: leaseParams,
      body: strict({ email: z.email() }),
      handler: ({ params, body, session }) =>
        leases.inviteLessee(actor(params, session), params.leaseId, body.email),
    }),
    route({
      method: "GET",
      path: `${ORGANIZATION}/leases`,
      permission: "leases.view",
      params: organizationParams,
      query: strict({
        buildingId: uuid.optional(),
        unitId: uuid.optional(),
        state: z.enum(LEASE_STATES).optional(),
      }),
      handler: ({ params, query }) => leases.list(params.organizationId, query),
    }),
    route({
      method: "GET",
      path: `${ORGANIZATION}/leases/:leaseId`,
      params: leaseParams,
      handler: ({ params, session }) => leases.get(actor(params, session), params.leaseId),
    }),
    route({
      method: "GET",
      path: "/me/leases",
      handler: ({ session }) => leases.mine(session.user.id),
    }),
  ];
}

import { inject } from "@needle-di/core";
import { or } from "@prisma/orm-postgres/orm-client";
import { InvitationsService } from "../access/invitations.service.ts";
import { AuditService } from "../audit/audit.service.ts";
import { localDay } from "../catalog/catalog.service.ts";
import { type Database, mustExist, type Tx } from "../db/client.ts";
import type { UnitKind } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";
import { DB } from "../di.ts";
import { BadRequestException, ConflictException, NotFoundException } from "../http/errors.ts";
import { Logger } from "../http/logger.ts";
import { closeBuildingAccess, freeAccountName, linkToBuilding } from "./building-access.ts";

type Scope = { organizationId: string; actorId: string };

export interface UnitInput {
  name: string;
  kind: UnitKind;
  floorId?: string | null;
  cadastralReference?: string | null;
}

/** Who a Unit goes to: nobody (back to the Organization), an account, or someone new by email. */
export type Buyer = string | null | { name: string; email: string };

export class UnitsService {
  private readonly logger = new Logger(UnitsService.name);

  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly invitations: InvitationsService = inject(InvitationsService),
  ) {}

  async create(scope: Scope, buildingId: string, input: UnitInput) {
    const building = await this.db.orm.public.Buildings.where({
      id: buildingId,
      organizationId: scope.organizationId,
    })
      .select("id")
      .first();
    if (!building) throw new NotFoundException("Building not found");
    await this.assertFloor(buildingId, input.floorId);
    const id = await this.write(async (tx) => {
      const unit = await tx.orm.public.Units.create({
        organizationId: scope.organizationId,
        buildingId,
        ...this.columns(input),
      });
      await this.record(tx, scope, "unit.created", unit.id, { buildingId });
      return unit.id;
    });
    return this.get(scope.organizationId, id);
  }

  async update(scope: Scope, unitId: string, input: UnitInput) {
    const unit = await this.get(scope.organizationId, unitId);
    await this.assertFloor(unit.buildingId, input.floorId);
    await this.write(async (tx) => {
      mustExist(await tx.orm.public.Units.where({ id: unitId }).updateFirst(this.columns(input)));
      await this.record(tx, scope, "unit.updated", unitId);
    });
    return this.get(scope.organizationId, unitId);
  }

  list(organizationId: string, buildingId?: string) {
    return this.db.orm.public.Units.where({ organizationId })
      .with((q) => buildingId && q.where({ buildingId }))
      .include("ownerAccount", (r) => r.select("id", "name"))
      .orderBy((r) => r.name.asc())
      .all();
  }

  async get(organizationId: string, unitId: string) {
    const unit = await this.db.orm.public.Units.where({ id: unitId, organizationId })
      .include("ownerAccount", (r) =>
        r
          .select("id", "name")
          .include("clientAccountMembers", (r) => r.where({ role: "owner" }).select("id")),
      )
      .first();
    if (!unit) throw new NotFoundException("Unit not found");
    if (!unit.ownerAccount) return { ...unit, ownerAccount: null };
    const { clientAccountMembers, ...account } = unit.ownerAccount;
    return { ...unit, ownerAccount: { ...account, joined: clientAccountMembers.length > 0 } };
  }

  /** The Units of every Client Account the Person is the Account Owner of. */
  async mine(personId: string) {
    const accounts = await ownedAccounts(this.db, personId);
    if (accounts.length === 0) return [];
    return this.db.orm.public.Units.where((r) => r.ownerAccountId.in(accounts))
      .include("ownerAccount", (r) => r.select("id", "name"))
      .include("building", (r) => r.select("id", "name"))
      .orderBy((r) => r.name.asc())
      .all();
  }

  /**
   * Records a sale. A Lease in force goes on with
   * the new owner as its landlord, and the ones that already ended stay with the old one.
   */
  async setOwner(scope: Scope, unitId: string, buyer: Buyer, now = new Date()) {
    await this.get(scope.organizationId, unitId);
    if (typeof buyer === "string") {
      const account = await this.db.orm.public.ClientAccounts.where({
        id: buyer,
        organizationId: scope.organizationId,
      })
        .select("id")
        .first();
      if (!account) throw new NotFoundException("Client account not found");
    }
    await this.db.transaction(async (tx) => {
      const unit = await tx.orm.public.Units.where({ id: unitId }).forUpdate().firstOrThrow();
      const ownerAccountId =
        buyer === null || typeof buyer === "string"
          ? buyer
          : (
              await tx.orm.public.ClientAccounts.create({
                organizationId: scope.organizationId,
                name: await freeAccountName(tx, scope.organizationId, buyer.name.trim()),
                kind: "residential_unit",
              })
            ).id;
      if (unit.ownerAccountId === ownerAccountId) return;
      const { timeZone } = await tx.orm.public.Buildings.whereUnique({ id: unit.buildingId })
        .select("timeZone")
        .firstOrThrow();
      const today = localDay(timeZone, now);
      const current = () =>
        tx.orm.public.Leases.where({ unitId }).where((r) =>
          or(r.endedOn.isNull(), r.endedOn.gte(today)),
        );
      if (ownerAccountId) {
        const own = await current().where({ lesseeAccountId: ownerAccountId }).select("id").first();
        if (own) throw new ConflictException("End the lease before its lessee buys the unit");
      }
      mustExist(await tx.orm.public.Units.where({ id: unitId }).updateFirst({ ownerAccountId }));
      await current().updateAndCount({ landlordAccountId: ownerAccountId });
      if (ownerAccountId)
        await linkToBuilding(tx, scope.organizationId, ownerAccountId, unit.buildingId);
      if (unit.ownerAccountId)
        await closeBuildingAccess(tx, unit.ownerAccountId, unit.buildingId, today);
      await this.record(tx, scope, "unit.owner_changed", unitId, {
        from: unit.ownerAccountId,
        to: ownerAccountId,
      });
    });
    if (buyer !== null && typeof buyer !== "string") {
      // The sale stands even if the mail fails: the Invitation can be sent again.
      await this.inviteOwner(scope, unitId, buyer.email).catch((error: unknown) =>
        this.logger.error(`Invitation of a unit owner failed: ${String(error)}`, error),
      );
    }
    return this.get(scope.organizationId, unitId);
  }

  /** Invites the owner to administer their account; again, if the first Invitation expired. */
  async inviteOwner(scope: Scope, unitId: string, email: string) {
    const { ownerAccount } = await this.get(scope.organizationId, unitId);
    if (!ownerAccount) throw new BadRequestException("The unit belongs to the organization");
    if (ownerAccount.joined)
      throw new ConflictException("The owner already administers their account");
    return this.invitations.inviteToClientAccount({
      organizationId: scope.organizationId,
      clientAccountId: ownerAccount.id,
      email,
      invitedBy: scope.actorId,
      memberRole: "owner",
    });
  }

  // ---- Helpers --------------------------------------------------------------------------

  private columns(input: UnitInput) {
    return {
      name: input.name.trim(),
      kind: input.kind,
      floorId: input.floorId ?? null,
      cadastralReference: input.cadastralReference ?? null,
    };
  }

  private async assertFloor(buildingId: string, floorId?: string | null) {
    if (!floorId) return;
    const floor = await this.db.orm.public.Floors.where({ id: floorId, buildingId })
      .select("id")
      .first();
    if (!floor) throw new BadRequestException("That floor is not in the building");
  }

  private async write<T>(run: (tx: Tx) => Promise<T>) {
    try {
      return await this.db.transaction(run);
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("Another unit has this name or cadastral reference");
      throw error;
    }
  }

  private record(
    tx: Tx,
    scope: Scope,
    action: string,
    unitId: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      organizationId: scope.organizationId,
      actor: { kind: "person", personId: scope.actorId },
      action,
      subject: { type: "unit", id: unitId },
      metadata,
    });
  }
}

/** The Client Accounts a Person administers, in any Organization. */
export async function ownedAccounts(db: Database, personId: string) {
  const rows = await db.orm.public.ClientAccountMembers.where({ personId, role: "owner" })
    .select("clientAccountId")
    .all();
  return rows.map((r) => r.clientAccountId);
}

import { inject } from "@needle-di/core";
import { or } from "@prisma/orm-postgres/orm-client";
import { InvitationsService } from "../access/invitations.service.ts";
import type { Permission } from "../access/permissions.ts";
import { AuditService } from "../audit/audit.service.ts";
import { localDay } from "../catalog/catalog.service.ts";
import { type Database, mustExist, type Tx } from "../db/client.ts";
import type { LeaseKind, LeaseState } from "../db/enums.ts";
import { isExclusionViolation, isUniqueViolation } from "../db/errors.ts";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { Logger } from "../http/logger.ts";
import { closeBuildingAccess, freeAccountName, linkToBuilding } from "./building-access.ts";
import { ownedAccounts } from "./units.service.ts";

type Scope = { organizationId: string; actorId: string };

export interface LeaseTerms {
  kind: LeaseKind;
  /** The agreed end. The Lease goes on after it until someone ends it. */
  endsOn?: string | null;
  rentCents: number;
  depositCents?: number;
}

export interface CreateLeaseInput extends LeaseTerms {
  startsOn: string;
  /** Exactly one of these: an account that exists, or a new lessee who gets an Invitation. */
  lesseeAccountId?: string;
  lessee?: { name: string; email: string };
}

const stateOf = (lease: { startsOn: string; endedOn: string | null }, today: string): LeaseState =>
  lease.endedOn !== null && lease.endedOn < today
    ? "ended"
    : lease.startsOn > today
      ? "upcoming"
      : "in_force";

export class LeasesService {
  private readonly logger = new Logger(LeasesService.name);

  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly invitations: InvitationsService = inject(InvitationsService),
  ) {}

  // ---- Signing and ending ----------------------------------------------------------------

  async create(scope: Scope, unitId: string, input: CreateLeaseInput) {
    if (Boolean(input.lesseeAccountId) === Boolean(input.lessee))
      throw new BadRequestException("Give either lesseeAccountId or lessee");
    this.checkDays(input.startsOn, input.endsOn);
    const unit = await this.db.orm.public.Units.where({
      id: unitId,
      organizationId: scope.organizationId,
    })
      .include("building", (r) => r.select("name"))
      .first();
    // The same answer for a Unit that is not there and one that is not theirs to lease.
    if (!unit) throw new ForbiddenException();
    await this.assertLandlord(scope, unit.ownerAccountId);
    if (input.lesseeAccountId)
      await this.assertKnownLessee(scope, unit.ownerAccountId, input.lesseeAccountId);

    const lease = await this.write(async (tx) => {
      // A sale locks the same row, so the landlord cannot change halfway.
      const locked = await tx.orm.public.Units.where({ id: unitId }).forUpdate().firstOrThrow();
      if (locked.ownerAccountId !== unit.ownerAccountId)
        throw new ConflictException("The unit changed owner; try again");
      const lesseeAccountId =
        input.lesseeAccountId ??
        (
          await tx.orm.public.ClientAccounts.create({
            organizationId: scope.organizationId,
            // Staff see every account, so the one of a sold Unit does not say where they live.
            name: await freeAccountName(
              tx,
              scope.organizationId,
              unit.ownerAccountId
                ? input.lessee!.name.trim()
                : `${input.lessee!.name.trim()} (${unit.building!.name}, ${unit.name})`,
            ),
            kind: input.kind === "commercial" ? "company" : "residential_unit",
          })
        ).id;
      const created = await tx.orm.public.Leases.create({
        organizationId: scope.organizationId,
        unitId,
        landlordAccountId: unit.ownerAccountId,
        lesseeAccountId,
        startsOn: input.startsOn,
        ...this.terms(input),
      });
      await linkToBuilding(tx, scope.organizationId, lesseeAccountId, unit.buildingId);
      await this.record(tx, scope, "lease.created", created, { unitId, lesseeAccountId });
      return created;
    });

    // After the commit: a mail that fails must not undo the Lease, and it can be sent again.
    if (input.lessee)
      await this.inviteLessee(scope, lease.id, input.lessee.email).catch((error: unknown) =>
        this.logger.error(`Invitation of a lessee failed: ${String(error)}`, error),
      );
    return this.get(scope, lease.id);
  }

  /** Corrects the terms. The Unit, the parties and the first day never change: that is a new Lease. */
  async update(scope: Scope, leaseId: string, input: LeaseTerms) {
    const lease = await this.asLandlord(scope, leaseId);
    this.checkDays(lease.startsOn, input.endsOn);
    await this.db.transaction(async (tx) => {
      mustExist(await tx.orm.public.Leases.where({ id: leaseId }).updateFirst(this.terms(input)));
      await this.record(tx, scope, "lease.updated", lease);
    });
    return this.get(scope, leaseId);
  }

  /** Sets the last day, which may be in the future and may be corrected until it has passed. */
  async end(scope: Scope, leaseId: string, endedOn: string, now = new Date()) {
    const lease = await this.asLandlord(scope, leaseId);
    if (endedOn < lease.startsOn)
      throw new BadRequestException("A lease cannot end before it starts");
    await this.write(async (tx) => {
      const changed = await tx.orm.public.Leases.where({
        id: leaseId,
        accessClosedAt: null,
      }).updateAndCount({ endedOn });
      if (changed === 0) throw new ConflictException("The lease already ended");
      await this.record(tx, scope, "lease.ended", lease, { endedOn });
    });
    await this.closeEnded(now, leaseId);
    return this.get(scope, leaseId);
  }

  /** Invites the lessee to administer their account; again, if the first Invitation expired. */
  async inviteLessee(scope: Scope, leaseId: string, email: string) {
    const lease = await this.asLandlord(scope, leaseId);
    const owner = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId: lease.lesseeAccountId,
      role: "owner",
    })
      .select("id")
      .first();
    if (owner) throw new ConflictException("The lessee already administers their account");
    return this.invitations.inviteToClientAccount({
      organizationId: scope.organizationId,
      clientAccountId: lease.lesseeAccountId,
      email,
      invitedBy: scope.actorId,
      memberRole: "owner",
    });
  }

  /**
   * Closes the access of the Leases whose last day has passed. Each one is claimed with a
   * conditional update, so it runs once however many instances try.
   */
  async closeEnded(now = new Date(), leaseId?: string) {
    const due = await this.db.orm.public.Leases.where({ accessClosedAt: null })
      .where((r) => r.endedOn.isNotNull())
      .with((q) => leaseId && q.where({ id: leaseId }))
      .include("unit", (r) => r.include("building", (r) => r.select("id", "timeZone")))
      .all();
    let closed = 0;
    for (const lease of due) {
      const building = lease.unit!.building!;
      const today = localDay(building.timeZone, now);
      if (lease.endedOn! >= today) continue;
      await this.db.transaction(async (tx) => {
        const claimed = await tx.orm.public.Leases.where({
          id: lease.id,
          accessClosedAt: null,
          endedOn: lease.endedOn,
        }).updateAndCount({ accessClosedAt: now });
        if (claimed === 0) return;
        await closeBuildingAccess(tx, lease.lesseeAccountId, building.id, today);
        await this.audit.record(tx, {
          organizationId: lease.organizationId,
          actor: { kind: "system" },
          action: "lease.access_closed",
          subject: { type: "lease", id: lease.id },
        });
        closed++;
      });
    }
    return closed;
  }

  // ---- Reading -----------------------------------------------------------------------------

  /** What staff see: the Leases of the Organization. What happens in a sold Unit is its owner's. */
  async list(
    organizationId: string,
    filter: { buildingId?: string; unitId?: string; state?: LeaseState },
    now = new Date(),
  ) {
    const rows = await this.detailed()
      .where({ organizationId, landlordAccountId: null })
      .with((q) => filter.unitId && q.where({ unitId: filter.unitId }))
      .with(
        (q) => filter.buildingId && q.where((r) => r.unit.some({ buildingId: filter.buildingId! })),
      )
      .orderBy((r) => r.startsOn.desc())
      .all();
    return rows
      .map((row) => this.view(row, now))
      .filter((lease) => !filter.state || lease.state === filter.state);
  }

  async get(scope: Scope, leaseId: string, now = new Date()) {
    const row = await this.detailed()
      .where({ id: leaseId, organizationId: scope.organizationId })
      .first();
    if (!row) throw new NotFoundException("Lease not found");
    const accounts = await ownedAccounts(this.db, scope.actorId);
    const party =
      accounts.includes(row.lesseeAccountId) ||
      (row.landlordAccountId !== null && accounts.includes(row.landlordAccountId));
    const staff = row.landlordAccountId === null && (await this.can(scope, "leases.view"));
    if (!party && !staff) throw new NotFoundException("Lease not found");
    return this.view(row, now);
  }

  /** The Leases of the accounts the Person administers, on either side. */
  async mine(personId: string, now = new Date()) {
    const accounts = await ownedAccounts(this.db, personId);
    if (accounts.length === 0) return [];
    const rows = await this.detailed()
      .where((r) => or(r.lesseeAccountId.in(accounts), r.landlordAccountId.in(accounts)))
      .orderBy((r) => r.startsOn.desc())
      .all();
    return rows.map((row) => ({
      ...this.view(row, now),
      as: accounts.includes(row.lesseeAccountId) ? ("lessee" as const) : ("landlord" as const),
    }));
  }

  // ---- Helpers -----------------------------------------------------------------------------

  private detailed() {
    return this.db.orm.public.Leases.include("unit", (r) =>
      r.select("id", "name", "kind").include("building", (r) => r.select("id", "name", "timeZone")),
    )
      .include("organization", (r) => r.select("id", "name"))
      .include("landlordAccount", (r) => r.select("id", "name"))
      .include("lesseeAccount", (r) =>
        r
          .select("id", "name")
          .include("clientAccountMembers", (r) => r.where({ role: "owner" }).select("id")),
      );
  }

  private view(
    row: NonNullable<Awaited<ReturnType<ReturnType<LeasesService["detailed"]>["first"]>>>,
    now: Date,
  ) {
    const { building, ...unit } = row.unit!;
    const { timeZone, ...place } = building!;
    const { clientAccountMembers, ...lessee } = row.lesseeAccount!;
    const today = localDay(timeZone, now);
    return {
      id: row.id,
      organizationId: row.organizationId,
      organization: row.organization!,
      unit: { ...unit, building: place },
      kind: row.kind,
      startsOn: row.startsOn,
      endsOn: row.endsOn,
      endedOn: row.endedOn,
      state: stateOf(row, today),
      /** `null` is the Organization itself. */
      landlord: row.landlordAccount,
      /** `joined` says whether anyone accepted the Invitation to administer the account. */
      lessee: { ...lessee, joined: clientAccountMembers.length > 0 },
      rentCents: row.rentCents,
      depositCents: row.depositCents,
      createdAt: row.createdAt,
    };
  }

  private terms(input: LeaseTerms) {
    return {
      kind: input.kind,
      endsOn: input.endsOn ?? null,
      rentCents: input.rentCents,
      depositCents: input.depositCents ?? 0,
    };
  }

  private checkDays(startsOn: string, endsOn?: string | null) {
    if (endsOn && endsOn < startsOn)
      throw new BadRequestException("A lease cannot end before it starts");
  }

  /** The lease, if the actor is on the side that leases it out. */
  private async asLandlord(scope: Scope, leaseId: string) {
    const lease = await this.db.orm.public.Leases.where({
      id: leaseId,
      organizationId: scope.organizationId,
    }).first();
    if (!lease) throw new ForbiddenException();
    await this.assertLandlord(scope, lease.landlordAccountId);
    return lease;
  }

  /** Staff lease out what the Organization owns; a sold Unit is only for its owner to lease. */
  private async assertLandlord(scope: Scope, landlordAccountId: string | null) {
    const allowed = landlordAccountId
      ? (await ownedAccounts(this.db, scope.actorId)).includes(landlordAccountId)
      : await this.can(scope, "leases.manage");
    if (!allowed) throw new ForbiddenException();
  }

  /** An owner can only name accounts that already leased from them, never browse the others. */
  private async assertKnownLessee(
    scope: Scope,
    landlordAccountId: string | null,
    lesseeAccountId: string,
  ) {
    if (lesseeAccountId === landlordAccountId)
      throw new BadRequestException("The owner cannot lease the unit to themselves");
    const known = landlordAccountId
      ? await this.db.orm.public.Leases.where({ landlordAccountId, lesseeAccountId })
          .select("id")
          .first()
      : await this.db.orm.public.ClientAccounts.where({
          id: lesseeAccountId,
          organizationId: scope.organizationId,
        })
          .select("id")
          .first();
    if (!known) throw new NotFoundException("Client account not found");
  }

  private async can(scope: Scope, permission: Permission) {
    const staff = await this.db.orm.public.Memberships.where({
      organizationId: scope.organizationId,
      personId: scope.actorId,
    })
      .include("role", (r) => r.select("permissions"))
      .first();
    return Boolean(staff?.role!.permissions.includes(permission));
  }

  private async write<T>(run: (tx: Tx) => Promise<T>) {
    try {
      return await this.db.transaction(run);
    } catch (error) {
      if (isExclusionViolation(error))
        throw new ConflictException("The unit already has a lease on those days");
      if (isUniqueViolation(error))
        throw new ConflictException("Another account just took that name; try again");
      throw error;
    }
  }

  /** Staff read the audit trail, so the entry of a sold Unit's Lease says nothing about it. */
  private record(
    tx: Tx,
    scope: Scope,
    action: string,
    lease: { id: string; landlordAccountId: string | null },
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      organizationId: scope.organizationId,
      actor: { kind: "person", personId: scope.actorId },
      action,
      subject: { type: "lease", id: lease.id },
      metadata: lease.landlordAccountId ? undefined : metadata,
    });
  }
}

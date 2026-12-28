import { type Database, type Executor, mustExist, type Tx } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { or } from "@prisma/orm-postgres/orm-client";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { KeycloakAccounts } from "../auth/keycloak-accounts.ts";
import type { DataSubjectRequestStatus, DataSubjectRequestType } from "../db/enums.ts";

export class DataSubjectRequestsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly accounts: KeycloakAccounts = inject(KeycloakAccounts),
  ) {}

  /** Staff or a Member of the Organization may file; anyone else has no data there. */
  async file(
    organizationId: string,
    personId: string,
    input: { type: DataSubjectRequestType; details?: string },
  ) {
    if (!(await this.isRelated(this.db, organizationId, personId))) throw new ForbiddenException();
    if (["correction", "objection"].includes(input.type) && !input.details?.trim()) {
      throw new BadRequestException("Say what should be corrected or what you object to");
    }
    return this.db.transaction(async (tx) => {
      const created = await tx.orm.public.DataSubjectRequests.create({
        organizationId,
        personId,
        type: input.type,
        details: input.details?.trim() || null,
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "data_subject_request.filed",
        subject: { type: "data_subject_request", id: created.id },
        metadata: { type: input.type },
      });
      return created;
    });
  }

  mine(personId: string) {
    return this.db.orm.public.DataSubjectRequests.where({ personId })
      .orderBy((r) => r.createdAt.desc())
      .all();
  }

  list(organizationId: string, status?: DataSubjectRequestStatus) {
    return this.db.orm.public.DataSubjectRequests.where({ organizationId })
      .with((q) => status && q.where({ status }))
      .orderBy((r) => r.createdAt.desc())
      .all();
  }

  /** What this Organization holds about the Person. References and the Person's own data only. */
  async export(organizationId: string, actorId: string, requestId: string) {
    const request = await this.find(organizationId, requestId);
    if (request.type !== "access" && request.type !== "export")
      throw new BadRequestException("Only access and export requests produce a data file");
    const personId = request.personId;
    const person = await this.db.orm.public.People.whereUnique({ id: personId }).firstOrThrow();
    const [staffRows, accountRows, consentRows, filed, activity, filedAccess, meters] =
      await Promise.all([
        this.db.orm.public.Memberships.where({ organizationId, personId })
          .select("createdAt")
          .include("role", (r) => r.select("name"))
          .all(),
        this.db.orm.public.ClientAccountMembers.where({ organizationId, personId })
          .select("role", "createdAt", "clientAccountId")
          .include("clientAccount", (r) => r.select("name"))
          .all(),
        this.db.orm.public.Consents.where({ organizationId, personId })
          .select("acceptedAt")
          .include("privacyNotice", (r) => r.select("version"))
          .all(),
        this.db.orm.public.DataSubjectRequests.where({ organizationId, personId })
          .select("type", "status", "createdAt")
          .all(),
        this.db.orm.public.AuditRecords.where({ organizationId, actorPersonId: personId })
          .select("action", "occurredAt")
          .all(),
        this.db.orm.public.AccessRequests.where({ organizationId, email: person.email })
          .select("createdAt", "status")
          .all(),
        this.db.orm.public.Meters.where({ organizationId, personId })
          .select("kind", "createdAt")
          .include("unit", (r) => r.select("name"))
          .all(),
      ]);
    // Only the Account Owner is a party to the Leases of an account; other Members are not.
    const owned = accountRows.filter((m) => m.role === "owner").map((m) => m.clientAccountId);
    const [unitRows, leaseRows, expenseRows] =
      owned.length === 0
        ? [[], [], []]
        : await Promise.all([
            this.db.orm.public.Units.where({ organizationId })
              .where((r) => r.ownerAccountId.in(owned))
              .select("name", "cadastralReference")
              .include("building", (r) => r.select("name"))
              .all(),
            this.db.orm.public.Leases.where({ organizationId })
              .where((r) => or(r.lesseeAccountId.in(owned), r.landlordAccountId.in(owned)))
              .include("unit", (r) => r.select("name"))
              .all(),
            this.db.orm.public.Expenses.where({ organizationId })
              .where((r) =>
                or(
                  r.ownerAccountId.in(owned),
                  r.lease.some((lease) => lease.lesseeAccountId.in(owned)),
                ),
              )
              .include("unit", (r) => r.select("name"))
              .include("document", (r) => r.select("name"))
              .all(),
          ]);
    const staff = staffRows.map((m) => ({ role: m.role!.name, since: m.createdAt }));
    const accountsOf = accountRows.map((m) => ({
      clientAccount: m.clientAccount!.name,
      role: m.role,
      since: m.createdAt,
    }));
    const given = consentRows.map((c) => ({
      version: c.privacyNotice!.version,
      acceptedAt: c.acceptedAt,
    }));
    await this.audit.record(this.db, {
      organizationId,
      actor: { kind: "person", personId: actorId },
      action: "data_subject_request.exported",
      subject: { type: "data_subject_request", id: request.id },
    });
    return {
      generatedAt: new Date(),
      person: { name: person.name, email: person.email, createdAt: person.createdAt },
      staffMemberships: staff,
      clientAccountMemberships: accountsOf,
      units: unitRows.map((u) => ({
        building: u.building!.name,
        name: u.name,
        cadastralReference: u.cadastralReference,
      })),
      leases: leaseRows.map((l) => ({
        unit: l.unit!.name,
        as: owned.includes(l.lesseeAccountId) ? "lessee" : "landlord",
        kind: l.kind,
        startsOn: l.startsOn,
        endsOn: l.endsOn,
        endedOn: l.endedOn,
        rentCents: l.rentCents,
        depositCents: l.depositCents,
      })),
      expenses: expenseRows.map((e) => ({
        unit: e.unit?.name ?? null,
        as: e.ownerAccountId && owned.includes(e.ownerAccountId) ? "owner" : "lessee",
        kind: e.kind,
        description: e.description,
        supplier: e.supplier,
        invoiceNumber: e.invoiceNumber,
        issuedOn: e.issuedOn,
        paidOn: e.paidOn,
        amountCents: e.amountCents,
        vatCents: e.vatCents,
        document: e.document?.name ?? null,
      })),
      // Staff produce this file and may not see consumption (ADR 0025): the Person downloads theirs.
      meters: meters.map((m) => ({
        unit: m.unit!.name,
        kind: m.kind,
        since: m.createdAt,
        data: "Only the person can see it, and downloads it from their meters in Tower",
      })),
      consents: given,
      accessRequests: filedAccess,
      dataSubjectRequests: filed,
      activity,
    };
  }

  /**
   * Completes a request. Deletion detaches the Person from this Organization and, when nothing
   * else ties them to Tower, anonymises their identity so the Reservations, Requests and Leases of others survive.
   */
  async complete(organizationId: string, actorId: string, requestId: string, note?: string) {
    const request = await this.find(organizationId, requestId);
    if (request.status !== "pending")
      throw new ConflictException("The request was already resolved");
    const run = async (tx: Tx) => {
      const { anonymised, keycloakSub } =
        request.type === "deletion"
          ? await this.erase(tx, organizationId, request.personId)
          : { anonymised: false, keycloakSub: null };
      await this.resolve(tx, request.id, actorId, "completed", note);
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "data_subject_request.completed",
        subject: { type: "data_subject_request", id: request.id },
        metadata: { type: request.type, anonymised },
      });
      // Last, so a failure here undoes everything and the request can be completed again.
      if (keycloakSub) await this.accounts.delete(keycloakSub);
      return { anonymised };
    };
    return this.db.transaction(run, { timeout: 15_000 });
  }

  async reject(organizationId: string, actorId: string, requestId: string, note: string) {
    const request = await this.find(organizationId, requestId);
    if (request.status !== "pending")
      throw new ConflictException("The request was already resolved");
    await this.db.transaction(async (tx) => {
      await this.resolve(tx, request.id, actorId, "rejected", note);
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "data_subject_request.rejected",
        subject: { type: "data_subject_request", id: request.id },
        metadata: { type: request.type },
      });
    });
  }

  private async resolve(
    tx: Executor,
    requestId: string,
    actorId: string,
    status: "completed" | "rejected",
    note?: string,
  ) {
    // The conditional update makes the resolution final even under concurrent requests.
    const claimed = await tx.orm.public.DataSubjectRequests.where({
      id: requestId,
      status: "pending",
    }).updateAndCount({
      status,
      resolvedBy: actorId,
      resolvedAt: new Date(),
      resolutionNote: note?.trim() || null,
    });
    if (claimed === 0) throw new ConflictException("The request was already resolved");
  }

  /** Says whether the identity was anonymised, and which Keycloak account it leaves behind. */
  private async erase(tx: Executor, organizationId: string, personId: string) {
    const owned = (
      await tx.orm.public.ClientAccountMembers.where({
        organizationId,
        personId,
        role: "owner",
      }).aggregate((agg) => ({ total: agg.count() }))
    ).total;
    if (owned > 0) throw new ConflictException("Transfer ownership of their client accounts first");

    const staff = await tx.orm.public.Memberships.where({ organizationId, personId })
      .select("roleId")
      .include("role", (r) => r.select("isBase"))
      .first();
    if (staff?.role!.isBase) {
      const admins = (
        await tx.orm.public.Memberships.where({ organizationId, roleId: staff.roleId }).aggregate(
          (agg) => ({ total: agg.count() }),
        )
      ).total;
      if (admins <= 1)
        throw new ConflictException("The organization needs at least one administrator");
    }

    await tx.orm.public.Memberships.where({ organizationId, personId }).deleteAndCount();
    await tx.orm.public.ClientAccountMembers.where({ organizationId, personId }).deleteAndCount();
    await tx.orm.public.Meters.where({ organizationId, personId }).deleteAndCount();

    // Still tied to another Organization: leave the identity alone.
    const otherStaff = await tx.orm.public.Memberships.where({ personId }).select("id").first();
    const otherMember = await tx.orm.public.ClientAccountMembers.where({ personId })
      .select("id")
      .first();
    if (otherStaff || otherMember) return { anonymised: false, keycloakSub: null };

    const person = await tx.orm.public.People.whereUnique({ id: personId }).firstOrThrow();
    const email = person.email;
    await tx.orm.public.Invitations.where({ email }).deleteAndCount();
    await tx.orm.public.AccessRequests.where({ email }).updateAndCount({
      name: "Anonymised",
      email: `anonymised-${personId}@anonymised.invalid`,
      message: null,
    });
    mustExist(
      await tx.orm.public.People.where({ id: personId }).updateFirst({
        name: "Anonymised",
        email: `anonymised-${personId}@anonymised.invalid`,
        keycloakSub: null,
      }),
    );
    return { anonymised: true, keycloakSub: person.keycloakSub };
  }

  private async isRelated(executor: Executor, organizationId: string, personId: string) {
    const staff = await executor.orm.public.Memberships.where({ organizationId, personId })
      .select("id")
      .first();
    if (staff) return true;
    const member = await executor.orm.public.ClientAccountMembers.where({
      organizationId,
      personId,
    })
      .select("id")
      .first();
    return Boolean(member);
  }

  private async find(organizationId: string, requestId: string) {
    const request = await this.db.orm.public.DataSubjectRequests.where({
      id: requestId,
      organizationId,
    }).first();
    if (!request) throw new NotFoundException("Data subject request not found");
    return request;
  }
}

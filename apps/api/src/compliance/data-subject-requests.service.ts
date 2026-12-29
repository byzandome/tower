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
    if (["correction", "objection", "restriction"].includes(input.type) && !input.details?.trim()) {
      throw new BadRequestException(
        "Say what should be corrected, restricted or what you object to",
      );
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
      .include("person", (r) => r.select("name", "email"))
      .orderBy((r) => r.createdAt.desc())
      .all();
  }

  /** Takes back a request nobody has resolved yet. The Audit Records keep that it was filed. */
  async withdraw(personId: string, requestId: string) {
    await this.db.transaction(async (tx) => {
      const request = await tx.orm.public.DataSubjectRequests.where({ id: requestId, personId })
        .select("organizationId", "type", "status")
        .first();
      if (!request) throw new NotFoundException("Data subject request not found");
      const gone = await tx.orm.public.DataSubjectRequests.where({
        id: requestId,
        status: "pending",
      }).deleteAndCount();
      if (gone === 0) throw new ConflictException("The request was already resolved");
      await this.audit.record(tx, {
        organizationId: request.organizationId,
        actor: { kind: "person", personId },
        action: "data_subject_request.withdrawn",
        subject: { type: "data_subject_request", id: requestId },
        metadata: { type: request.type },
      });
    });
  }

  /**
   * Everything a Person needs to exercise their rights, per Organization they belong to: the
   * notice in force, what would stop their deletion, and what they have asked for.
   */
  async overview(personId: string) {
    const [related, filed] = await Promise.all([
      this.relatedTo(this.db, personId),
      this.mine(personId),
    ]);
    const ids = [...new Set([...related, ...filed.map((r) => r.organizationId)])];
    const organizations = await this.db.orm.public.Organizations.where((r) => r.id.in(ids))
      .select("id", "name")
      .orderBy((r) => r.name.asc())
      .all();
    return Promise.all(
      organizations.map(async ({ id, name }) => {
        const notice = await this.db.orm.public.PrivacyNotices.where({ organizationId: id })
          .orderBy((r) => r.version.desc())
          .first();
        const consent =
          notice &&
          (await this.db.orm.public.Consents.where({ privacyNoticeId: notice.id, personId })
            .select("acceptedAt")
            .first());
        return {
          id,
          name,
          member: related.includes(id),
          notice: notice
            ? {
                version: notice.version,
                content: notice.content,
                acceptedAt: consent?.acceptedAt ?? null,
              }
            : null,
          blockers: await this.blockers(this.db, id, personId),
          requests: filed
            .filter((r) => r.organizationId === id)
            .map(({ id, type, status, details, resolutionNote, createdAt, resolvedAt }) => ({
              id,
              type,
              status,
              details,
              resolutionNote,
              createdAt,
              resolvedAt,
            })),
        };
      }),
    );
  }

  /**
   * "Delete my account". Each Organization the Person belongs to answers its own deletion request;
   * whoever belongs to none has nobody to wait for and is erased at once.
   */
  async deleteAccount(personId: string) {
    const related = await this.relatedTo(this.db, personId);
    if (related.length === 0) {
      await this.db.transaction(
        async (tx) => {
          const keycloakSub = await this.anonymise(tx, personId);
          await this.audit.record(tx, {
            organizationId: null,
            actor: { kind: "person", personId },
            action: "person.erased",
            subject: { type: "person", id: personId },
          });
          if (keycloakSub) await this.accounts.delete(keycloakSub);
        },
        { timeout: 15_000 },
      );
      return { erased: true };
    }
    for (const organizationId of related) {
      if ((await this.blockers(this.db, organizationId, personId)).length > 0)
        throw new ConflictException("Something has to be handed over before the account can go");
    }
    const pending = await this.db.orm.public.DataSubjectRequests.where({
      personId,
      type: "deletion",
      status: "pending",
    })
      .select("organizationId")
      .all();
    for (const organizationId of related) {
      if (pending.some((r) => r.organizationId === organizationId)) continue;
      await this.file(organizationId, personId, { type: "deletion" });
    }
    return { erased: false };
  }

  /**
   * What this Organization holds about the Person, for Staff to answer a request with. It leaves
   * out what the Organization may not see, which the Person downloads alone (ADR 0026).
   */
  async export(organizationId: string, actorId: string, requestId: string) {
    const request = await this.find(organizationId, requestId);
    if (request.type !== "access" && request.type !== "export")
      throw new BadRequestException("Only access and export requests produce a data file");
    const person = await this.db.orm.public.People.whereUnique({
      id: request.personId,
    }).firstOrThrow();
    const data = await this.dataIn(organizationId, person, { privateToo: false });
    await this.audit.record(this.db, {
      organizationId,
      actor: { kind: "person", personId: actorId },
      action: "data_subject_request.exported",
      subject: { type: "data_subject_request", id: request.id },
    });
    return {
      generatedAt: new Date(),
      person: { name: person.name, email: person.email, createdAt: person.createdAt },
      ...data,
      // Always the same words, so they do not tell whether there is anything.
      notIncluded:
        "Leases and expenses of private owners, what was done with them, and electricity and " +
        "water meters, if any. " +
        "Only the person can see them, in the file they download from Tower.",
    };
  }

  /** The same for every Organization at once and with what is private, for nobody but them. */
  async own(personId: string) {
    const person = await this.db.orm.public.People.whereUnique({ id: personId }).firstOrThrow();
    // Whoever left an Organization may still have data there.
    const [staff, members, consents, filed, reservations, requests, meters] = await Promise.all([
      this.db.orm.public.Memberships.where({ personId }).select("organizationId").all(),
      this.db.orm.public.ClientAccountMembers.where({ personId }).select("organizationId").all(),
      this.db.orm.public.Consents.where({ personId }).select("organizationId").all(),
      this.db.orm.public.DataSubjectRequests.where({ personId }).select("organizationId").all(),
      this.db.orm.public.Reservations.where({ personId }).select("organizationId").all(),
      this.db.orm.public.ServiceRequests.where({ personId }).select("organizationId").all(),
      this.db.orm.public.Meters.where({ personId })
        .include("unit", (r) => r.select("name"))
        .include("readings", (r) => r.select("day", "amount").orderBy((r) => r.day.asc()))
        .include("hours", (r) => r.select("day", "amounts").orderBy((r) => r.day.asc()))
        .all(),
    ]);
    const ids = [staff, members, consents, filed, reservations, requests, meters].flatMap((rows) =>
      rows.map((row) => row.organizationId),
    );
    const organizations = await this.db.orm.public.Organizations.where((r) =>
      r.id.in([...new Set(ids)]),
    )
      .select("id", "name")
      .orderBy((r) => r.name.asc())
      .all();
    return {
      generatedAt: new Date(),
      person: { name: person.name, email: person.email, createdAt: person.createdAt },
      organizations: await Promise.all(
        organizations.map(async ({ id, name }) => ({
          organization: name,
          ...(await this.dataIn(id, person, { privateToo: true })),
          meters: meters
            .filter((m) => m.organizationId === id)
            .map((m) => ({
              unit: m.unit!.name,
              kind: m.kind,
              since: m.createdAt,
              measuredIn: m.kind === "electricity" ? "Wh" : "litres",
              tariff: m.tariff,
              readings: m.readings,
              hours: m.hours,
            })),
        })),
      ),
    };
  }

  private async dataIn(
    organizationId: string,
    person: { id: string; email: string },
    /** Whether to include the Leases and Expenses of private owners. */
    { privateToo }: { privateToo: boolean },
  ) {
    const personId = person.id;
    const [
      staffRows,
      accountRows,
      consentRows,
      filed,
      activity,
      filedAccess,
      reservationRows,
      requestRows,
    ] = await Promise.all([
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
        .with((q) => !privateToo && q.where({ isPrivate: false }))
        .select("action", "occurredAt")
        .all(),
      this.db.orm.public.AccessRequests.where({ organizationId, email: person.email })
        .select("createdAt", "status")
        .all(),
      this.db.orm.public.Reservations.where({ organizationId, personId })
        .include("service", (r) => r.select("name"))
        .include("resource", (r) => r.select("name"))
        .include("clientAccount", (r) => r.select("name"))
        .orderBy((r) => r.startsAt.asc())
        .all(),
      this.db.orm.public.ServiceRequests.where({ organizationId, personId })
        .include("service", (r) => r.select("name"))
        .include("state", (r) => r.select("name"))
        .include("clientAccount", (r) => r.select("name"))
        .include("requestItems", (r) => r.select("name", "quantity", "unitPriceCents"))
        .orderBy((r) => r.createdAt.asc())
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
              .with((q) => !privateToo && q.where({ landlordAccountId: null }))
              .include("unit", (r) => r.select("name"))
              .all(),
            this.db.orm.public.Expenses.where({ organizationId })
              .where((r) =>
                or(
                  r.ownerAccountId.in(owned),
                  r.lease.some((lease) => lease.lesseeAccountId.in(owned)),
                ),
              )
              .with((q) => !privateToo && q.where({ ownerAccountId: null }))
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
    return {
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
      reservations: reservationRows.map((r) => ({
        service: r.service!.name,
        resource: r.resource!.name,
        clientAccount: r.clientAccount!.name,
        startsAt: r.startsAt,
        endsAt: r.endsAt,
        seats: r.seats,
        status: r.status,
        costCents: r.costCents,
        refundedCents: r.refundedCents,
        details: r.fields,
        checkedInAt: r.checkedInAt,
        cancelledAt: r.cancelledAt,
        createdAt: r.createdAt,
      })),
      requests: requestRows.map((r) => ({
        service: r.service!.name,
        clientAccount: r.clientAccount!.name,
        items: r.requestItems,
        note: r.note,
        details: r.fields,
        state: r.state!.name,
        status: r.status,
        costCents: r.costCents,
        refundedCents: r.refundedCents,
        createdAt: r.createdAt,
        closedAt: r.closedAt,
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
    const [blocker] = await this.blockers(tx, organizationId, personId);
    if (blocker === "owns_client_account")
      throw new ConflictException("Transfer ownership of their client accounts first");
    if (blocker === "last_administrator")
      throw new ConflictException("The organization needs at least one administrator");

    await tx.orm.public.Memberships.where({ organizationId, personId }).deleteAndCount();
    await tx.orm.public.ClientAccountMembers.where({ organizationId, personId }).deleteAndCount();
    await tx.orm.public.Meters.where({ organizationId, personId }).deleteAndCount();

    // Still tied to another Organization: leave the identity alone.
    if ((await this.relatedTo(tx, personId)).length > 0)
      return { anonymised: false, keycloakSub: null };
    return { anonymised: true, keycloakSub: await this.anonymise(tx, personId) };
  }

  /** Why an Organization cannot let this Person go yet. */
  private async blockers(executor: Executor, organizationId: string, personId: string) {
    const blockers: ("owns_client_account" | "last_administrator")[] = [];
    const owned = await executor.orm.public.ClientAccountMembers.where({
      organizationId,
      personId,
      role: "owner",
    })
      .select("id")
      .first();
    if (owned) blockers.push("owns_client_account");
    const staff = await executor.orm.public.Memberships.where({ organizationId, personId })
      .select("roleId")
      .include("role", (r) => r.select("isBase"))
      .first();
    if (staff?.role!.isBase) {
      const { total } = await executor.orm.public.Memberships.where({
        organizationId,
        roleId: staff.roleId,
      }).aggregate((agg) => ({ total: agg.count() }));
      if (total <= 1) blockers.push("last_administrator");
    }
    return blockers;
  }

  /** The Organizations the Person is Staff or a Member of. */
  private async relatedTo(executor: Executor, personId: string) {
    const [staff, members] = await Promise.all([
      executor.orm.public.Memberships.where({ personId }).select("organizationId").all(),
      executor.orm.public.ClientAccountMembers.where({ personId }).select("organizationId").all(),
    ]);
    return [...new Set([...staff, ...members].map((r) => r.organizationId))];
  }

  /**
   * Replaces the identity and deletes what only served the Person. Rows that others depend on, and
   * the Consents that prove what was accepted, stay. Returns the Keycloak account left behind.
   */
  private async anonymise(tx: Executor, personId: string) {
    const person = await tx.orm.public.People.whereUnique({ id: personId }).firstOrThrow();
    const email = person.email;
    const replacement = `anonymised-${personId}@anonymised.invalid`;
    await tx.orm.public.Meters.where({ personId }).deleteAndCount();
    await tx.orm.public.Notifications.where({ personId }).deleteAndCount();
    await tx.orm.public.PushDevices.where({ personId }).deleteAndCount();
    await tx.orm.public.NotificationPreferences.where({ personId }).deleteAndCount();
    await tx.orm.public.Messages.where({ personId }).deleteAndCount();
    await tx.orm.public.Invitations.where({ email }).deleteAndCount();
    await tx.orm.public.AccessRequests.where({ email }).updateAndCount({
      name: "Anonymised",
      email: replacement,
      message: null,
    });
    mustExist(
      await tx.orm.public.People.where({ id: personId }).updateFirst({
        name: "Anonymised",
        email: replacement,
        keycloakSub: null,
      }),
    );
    return person.keycloakSub;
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

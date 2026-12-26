import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { KeycloakAccounts } from "../auth/keycloak-accounts.ts";
import type { Database, Executor, Tx } from "../db/client.ts";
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
    return this.db.$transaction(async (tx) => {
      const created = await tx.dataSubjectRequests.create({
        data: {
          organizationId,
          personId,
          type: input.type,
          details: input.details?.trim() || null,
        },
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
    return this.db.dataSubjectRequests.findMany({
      where: { personId },
      orderBy: { createdAt: "desc" },
    });
  }

  list(organizationId: string, status?: DataSubjectRequestStatus) {
    return this.db.dataSubjectRequests.findMany({
      where: { organizationId, ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" },
    });
  }

  /** What this Organization holds about the Person. References and the Person's own data only. */
  async export(organizationId: string, actorId: string, requestId: string) {
    const request = await this.find(organizationId, requestId);
    if (request.type !== "access" && request.type !== "export")
      throw new BadRequestException("Only access and export requests produce a data file");
    const personId = request.personId;
    const person = await this.db.people.findUniqueOrThrow({ where: { id: personId } });
    const [staffRows, accountRows, consentRows, filed, activity, filedAccess] = await Promise.all([
      this.db.memberships.findMany({
        where: { organizationId, personId },
        select: { createdAt: true, role: { select: { name: true } } },
      }),
      this.db.clientAccountMembers.findMany({
        where: { organizationId, personId },
        select: { role: true, createdAt: true, clientAccount: { select: { name: true } } },
      }),
      this.db.consents.findMany({
        where: { organizationId, personId },
        select: { acceptedAt: true, privacyNotice: { select: { version: true } } },
      }),
      this.db.dataSubjectRequests.findMany({
        where: { organizationId, personId },
        select: { type: true, status: true, createdAt: true },
      }),
      this.db.auditRecords.findMany({
        where: { organizationId, actorPersonId: personId },
        select: { action: true, occurredAt: true },
      }),
      this.db.accessRequests.findMany({
        where: { organizationId, email: person.email },
        select: { createdAt: true, status: true },
      }),
    ]);
    const staff = staffRows.map((m) => ({ role: m.role.name, since: m.createdAt }));
    const accountsOf = accountRows.map((m) => ({
      clientAccount: m.clientAccount.name,
      role: m.role,
      since: m.createdAt,
    }));
    const given = consentRows.map((c) => ({
      version: c.privacyNotice.version,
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
      consents: given,
      accessRequests: filedAccess,
      dataSubjectRequests: filed,
      activity,
    };
  }

  /**
   * Completes a request. Deletion detaches the Person from this Organization and, when nothing
   * else ties them to Tower, anonymises their identity so rows the ledger depends on survive.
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
    return this.db.$transaction(run, { timeout: 15_000 });
  }

  async reject(organizationId: string, actorId: string, requestId: string, note: string) {
    const request = await this.find(organizationId, requestId);
    if (request.status !== "pending")
      throw new ConflictException("The request was already resolved");
    await this.db.$transaction(async (tx) => {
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
    const claimed = await tx.dataSubjectRequests.updateMany({
      where: { id: requestId, status: "pending" },
      data: {
        status,
        resolvedBy: actorId,
        resolvedAt: new Date(),
        resolutionNote: note?.trim() || null,
      },
    });
    if (claimed.count === 0) throw new ConflictException("The request was already resolved");
  }

  /** Says whether the identity was anonymised, and which Keycloak account it leaves behind. */
  private async erase(tx: Executor, organizationId: string, personId: string) {
    const owned = await tx.clientAccountMembers.count({
      where: { organizationId, personId, role: "owner" },
    });
    if (owned > 0) throw new ConflictException("Transfer ownership of their client accounts first");

    const staff = await tx.memberships.findFirst({
      where: { organizationId, personId },
      select: { roleId: true, role: { select: { isBase: true } } },
    });
    if (staff?.role.isBase) {
      const admins = await tx.memberships.count({
        where: { organizationId, roleId: staff.roleId },
      });
      if (admins <= 1)
        throw new ConflictException("The organization needs at least one administrator");
    }

    await tx.memberships.deleteMany({ where: { organizationId, personId } });
    await tx.clientAccountMembers.deleteMany({ where: { organizationId, personId } });

    // Still tied to another Organization: leave the identity alone.
    const otherStaff = await tx.memberships.findFirst({
      where: { personId },
      select: { id: true },
    });
    const otherMember = await tx.clientAccountMembers.findFirst({
      where: { personId },
      select: { id: true },
    });
    if (otherStaff || otherMember) return { anonymised: false, keycloakSub: null };

    const person = await tx.people.findUniqueOrThrow({ where: { id: personId } });
    const email = person.email;
    await tx.invitations.deleteMany({ where: { email } });
    await tx.accessRequests.updateMany({
      where: { email },
      data: {
        name: "Anonymised",
        email: `anonymised-${personId}@anonymised.invalid`,
        message: null,
      },
    });
    await tx.people.update({
      where: { id: personId },
      data: {
        name: "Anonymised",
        email: `anonymised-${personId}@anonymised.invalid`,
        keycloakSub: null,
      },
    });
    return { anonymised: true, keycloakSub: person.keycloakSub };
  }

  private async isRelated(executor: Executor, organizationId: string, personId: string) {
    const staff = await executor.memberships.findFirst({
      where: { organizationId, personId },
      select: { id: true },
    });
    if (staff) return true;
    const member = await executor.clientAccountMembers.findFirst({
      where: { organizationId, personId },
      select: { id: true },
    });
    return Boolean(member);
  }

  private async find(organizationId: string, requestId: string) {
    const request = await this.db.dataSubjectRequests.findFirst({
      where: { id: requestId, organizationId },
    });
    if (!request) throw new NotFoundException("Data subject request not found");
    return request;
  }
}

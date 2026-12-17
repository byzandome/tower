import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, count, desc, eq } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  type DataSubjectRequestStatus,
  type DataSubjectRequestType,
  accessRequests,
  accounts,
  auditRecords,
  clientAccountMembers,
  clientAccounts,
  consents,
  dataSubjectRequests,
  invitations,
  memberships,
  passkeys,
  people,
  privacyNotices,
  roles,
  sessions,
  verifications,
} from "../db/schema/index.ts";

type Executor = Pick<Database, "select" | "update" | "delete" | "insert">;

@Injectable()
export class DataSubjectRequestsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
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
      const [created] = await tx
        .insert(dataSubjectRequests)
        .values({
          organizationId,
          personId,
          type: input.type,
          details: input.details?.trim() || null,
        })
        .returning();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "data_subject_request.filed",
        subject: { type: "data_subject_request", id: created!.id },
        metadata: { type: input.type },
      });
      return created!;
    });
  }

  mine(personId: string) {
    return this.db
      .select()
      .from(dataSubjectRequests)
      .where(eq(dataSubjectRequests.personId, personId))
      .orderBy(desc(dataSubjectRequests.createdAt));
  }

  list(organizationId: string, status?: DataSubjectRequestStatus) {
    return this.db
      .select()
      .from(dataSubjectRequests)
      .where(
        and(
          eq(dataSubjectRequests.organizationId, organizationId),
          status ? eq(dataSubjectRequests.status, status) : undefined,
        ),
      )
      .orderBy(desc(dataSubjectRequests.createdAt));
  }

  /** What this Organization holds about the Person. References and the Person's own data only. */
  async export(organizationId: string, actorId: string, requestId: string) {
    const request = await this.find(organizationId, requestId);
    if (request.type !== "access" && request.type !== "export")
      throw new BadRequestException("Only access and export requests produce a data file");
    const personId = request.personId;
    const [person] = await this.db.select().from(people).where(eq(people.id, personId));
    const [staff, accountsOf, given, filed, activity, filedAccess] = await Promise.all([
      this.db
        .select({ role: roles.name, since: memberships.createdAt })
        .from(memberships)
        .innerJoin(roles, eq(roles.id, memberships.roleId))
        .where(
          and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
        ),
      this.db
        .select({
          clientAccount: clientAccounts.name,
          role: clientAccountMembers.role,
          since: clientAccountMembers.createdAt,
        })
        .from(clientAccountMembers)
        .innerJoin(clientAccounts, eq(clientAccounts.id, clientAccountMembers.clientAccountId))
        .where(
          and(
            eq(clientAccountMembers.organizationId, organizationId),
            eq(clientAccountMembers.personId, personId),
          ),
        ),
      this.db
        .select({ version: privacyNotices.version, acceptedAt: consents.acceptedAt })
        .from(consents)
        .innerJoin(privacyNotices, eq(privacyNotices.id, consents.privacyNoticeId))
        .where(and(eq(consents.organizationId, organizationId), eq(consents.personId, personId))),
      this.db
        .select({
          type: dataSubjectRequests.type,
          status: dataSubjectRequests.status,
          createdAt: dataSubjectRequests.createdAt,
        })
        .from(dataSubjectRequests)
        .where(
          and(
            eq(dataSubjectRequests.organizationId, organizationId),
            eq(dataSubjectRequests.personId, personId),
          ),
        ),
      this.db
        .select({ action: auditRecords.action, occurredAt: auditRecords.occurredAt })
        .from(auditRecords)
        .where(
          and(
            eq(auditRecords.organizationId, organizationId),
            eq(auditRecords.actorPersonId, personId),
          ),
        ),
      this.db
        .select({ createdAt: accessRequests.createdAt, status: accessRequests.status })
        .from(accessRequests)
        .where(
          and(
            eq(accessRequests.organizationId, organizationId),
            eq(accessRequests.email, person!.email),
          ),
        ),
    ]);
    await this.audit.record(this.db, {
      organizationId,
      actor: { kind: "person", personId: actorId },
      action: "data_subject_request.exported",
      subject: { type: "data_subject_request", id: request.id },
    });
    return {
      generatedAt: new Date(),
      person: { name: person!.name, email: person!.email, createdAt: person!.createdAt },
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
    return this.db.transaction(async (tx) => {
      let anonymised = false;
      if (request.type === "deletion")
        anonymised = await this.erase(tx, organizationId, request.personId);
      await this.resolve(tx, request.id, actorId, "completed", note);
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "data_subject_request.completed",
        subject: { type: "data_subject_request", id: request.id },
        metadata: { type: request.type, anonymised },
      });
      return { anonymised };
    });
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
    const claimed = await tx
      .update(dataSubjectRequests)
      .set({
        status,
        resolvedBy: actorId,
        resolvedAt: new Date(),
        resolutionNote: note?.trim() || null,
      })
      .where(and(eq(dataSubjectRequests.id, requestId), eq(dataSubjectRequests.status, "pending")))
      .returning({ id: dataSubjectRequests.id });
    if (claimed.length === 0) throw new ConflictException("The request was already resolved");
  }

  /** Returns true when the Person's identity was anonymised. */
  private async erase(tx: Executor, organizationId: string, personId: string) {
    const owned = await tx
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.personId, personId),
          eq(clientAccountMembers.role, "owner"),
        ),
      );
    if (owned.length > 0)
      throw new ConflictException("Transfer ownership of their client accounts first");

    const [staff] = await tx
      .select({ roleId: memberships.roleId, isBase: roles.isBase })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    if (staff?.isBase) {
      const [{ admins } = { admins: 0 }] = await tx
        .select({ admins: count() })
        .from(memberships)
        .where(
          and(eq(memberships.organizationId, organizationId), eq(memberships.roleId, staff.roleId)),
        );
      if (admins <= 1)
        throw new ConflictException("The organization needs at least one administrator");
    }

    await tx
      .delete(memberships)
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    await tx
      .delete(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.personId, personId),
        ),
      );

    // Still tied to another Organization: leave the identity alone.
    const [otherStaff] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(eq(memberships.personId, personId));
    const [otherMember] = await tx
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(eq(clientAccountMembers.personId, personId));
    if (otherStaff || otherMember) return false;

    const [person] = await tx.select().from(people).where(eq(people.id, personId));
    const email = person!.email;
    await tx.delete(sessions).where(eq(sessions.userId, personId));
    await tx.delete(accounts).where(eq(accounts.userId, personId));
    await tx.delete(passkeys).where(eq(passkeys.userId, personId));
    await tx.delete(verifications).where(eq(verifications.identifier, email));
    await tx.delete(invitations).where(eq(invitations.email, email));
    await tx
      .update(accessRequests)
      .set({
        name: "Anonymised",
        email: `anonymised-${personId}@anonymised.invalid`,
        message: null,
      })
      .where(eq(accessRequests.email, email));
    await tx
      .update(people)
      .set({
        name: "Anonymised",
        email: `anonymised-${personId}@anonymised.invalid`,
        emailVerified: false,
        image: null,
      })
      .where(eq(people.id, personId));
    return true;
  }

  private async isRelated(executor: Executor, organizationId: string, personId: string) {
    const [staff] = await executor
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    if (staff) return true;
    const [member] = await executor
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.personId, personId),
        ),
      );
    return Boolean(member);
  }

  private async find(organizationId: string, requestId: string) {
    const [request] = await this.db
      .select()
      .from(dataSubjectRequests)
      .where(
        and(
          eq(dataSubjectRequests.id, requestId),
          eq(dataSubjectRequests.organizationId, organizationId),
        ),
      );
    if (!request) throw new NotFoundException("Data subject request not found");
    return request;
  }
}

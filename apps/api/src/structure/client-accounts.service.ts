import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, inArray } from "drizzle-orm";
import { InvitationsService } from "../access/invitations.service.ts";
import type { Permission } from "../access/permissions.ts";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  type ClientAccountKind,
  buildings,
  clientAccountBuildings,
  clientAccountMembers,
  clientAccounts,
  memberships,
  people,
  roles,
} from "../db/schema/index.ts";

type Scope = { organizationId: string; actorId: string };
const UNIQUE_VIOLATION = "23505";

const isUniqueViolation = (error: unknown): boolean => {
  const cause = (error as { cause?: { code?: string }; code?: string }) ?? {};
  return (cause.cause?.code ?? cause.code) === UNIQUE_VIOLATION;
};

@Injectable()
export class ClientAccountsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly invitations: InvitationsService,
  ) {}

  async create(scope: Scope, input: { name: string; kind: ClientAccountKind }) {
    try {
      return await this.db.transaction(async (tx) => {
        const [account] = await tx
          .insert(clientAccounts)
          .values({ organizationId: scope.organizationId, ...input })
          .returning();
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "client_account.created",
          subject: { type: "client_account", id: account!.id },
        });
        return account!;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("A client account with this name already exists");
      throw error;
    }
  }

  list(organizationId: string) {
    return this.db
      .select()
      .from(clientAccounts)
      .where(eq(clientAccounts.organizationId, organizationId))
      .orderBy(asc(clientAccounts.name));
  }

  /** One account with its Buildings and Members. Never returns another Organization's account. */
  async get(organizationId: string, clientAccountId: string) {
    const account = await this.find(organizationId, clientAccountId);
    const [accountBuildings, members] = await Promise.all([
      this.db
        .select({ id: buildings.id, name: buildings.name, type: buildings.type })
        .from(clientAccountBuildings)
        .innerJoin(buildings, eq(buildings.id, clientAccountBuildings.buildingId))
        .where(eq(clientAccountBuildings.clientAccountId, clientAccountId))
        .orderBy(asc(buildings.name)),
      this.db
        .select({
          personId: people.id,
          name: people.name,
          role: clientAccountMembers.role,
        })
        .from(clientAccountMembers)
        .innerJoin(people, eq(people.id, clientAccountMembers.personId))
        .where(eq(clientAccountMembers.clientAccountId, clientAccountId))
        .orderBy(asc(people.name)),
    ]);
    return { ...account, buildings: accountBuildings, members };
  }

  /** Replaces the set of Buildings the account consumes services in. */
  async setBuildings(scope: Scope, clientAccountId: string, buildingIds: string[]) {
    await this.find(scope.organizationId, clientAccountId);
    const unique = [...new Set(buildingIds)];
    if (unique.length > 0) {
      const found = await this.db
        .select({ id: buildings.id })
        .from(buildings)
        .where(
          and(eq(buildings.organizationId, scope.organizationId), inArray(buildings.id, unique)),
        );
      if (found.length !== unique.length) throw new NotFoundException("Building not found");
    }
    await this.db.transaction(async (tx) => {
      await tx
        .delete(clientAccountBuildings)
        .where(eq(clientAccountBuildings.clientAccountId, clientAccountId));
      if (unique.length > 0) {
        await tx.insert(clientAccountBuildings).values(
          unique.map((buildingId) => ({
            organizationId: scope.organizationId,
            clientAccountId,
            buildingId,
          })),
        );
      }
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "client_account.buildings_changed",
        subject: { type: "client_account", id: clientAccountId },
        metadata: { buildings: unique.length },
      });
    });
    return this.get(scope.organizationId, clientAccountId);
  }

  /** Makes an existing Member the Account Owner; the previous owner becomes a plain Member. */
  async setOwner(scope: Scope, clientAccountId: string, personId: string) {
    await this.find(scope.organizationId, clientAccountId);
    await this.db.transaction(async (tx) => {
      const [member] = await tx
        .select()
        .from(clientAccountMembers)
        .where(
          and(
            eq(clientAccountMembers.clientAccountId, clientAccountId),
            eq(clientAccountMembers.personId, personId),
          ),
        );
      if (!member) throw new BadRequestException("The person is not a member of this account");
      if (member.role === "owner") return;
      // Demote first: a partial unique index allows only one owner per account.
      await tx
        .update(clientAccountMembers)
        .set({ role: "member" })
        .where(
          and(
            eq(clientAccountMembers.clientAccountId, clientAccountId),
            eq(clientAccountMembers.role, "owner"),
          ),
        );
      await tx
        .update(clientAccountMembers)
        .set({ role: "owner" })
        .where(eq(clientAccountMembers.id, member.id));
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "client_account.owner_changed",
        subject: { type: "client_account", id: clientAccountId },
        metadata: { ownerPersonId: personId },
      });
    });
    return this.get(scope.organizationId, clientAccountId);
  }

  async invite(scope: Scope, clientAccountId: string, email: string) {
    await this.assertCanManage(scope, clientAccountId);
    return this.invitations.inviteToClientAccount({
      organizationId: scope.organizationId,
      clientAccountId,
      email,
      invitedBy: scope.actorId,
    });
  }

  async removeMember(scope: Scope, clientAccountId: string, personId: string) {
    await this.assertCanManage(scope, clientAccountId);
    await this.db.transaction(async (tx) => {
      const [member] = await tx
        .select()
        .from(clientAccountMembers)
        .where(
          and(
            eq(clientAccountMembers.clientAccountId, clientAccountId),
            eq(clientAccountMembers.personId, personId),
          ),
        );
      if (!member) throw new NotFoundException("Member not found");
      if (member.role === "owner")
        throw new ConflictException("Transfer ownership before removing the Account Owner");
      await tx.delete(clientAccountMembers).where(eq(clientAccountMembers.id, member.id));
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "client_account.member_removed",
        subject: { type: "client_account", id: clientAccountId },
        metadata: { personId },
      });
    });
  }

  /** The Account Owner or anyone holding `client_accounts.manage` in the Organization. */
  private async assertCanManage(scope: Scope, clientAccountId: string) {
    await this.find(scope.organizationId, clientAccountId);
    const [owner] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.clientAccountId, clientAccountId),
          eq(clientAccountMembers.personId, scope.actorId),
          eq(clientAccountMembers.role, "owner"),
        ),
      );
    if (owner) return;
    const [staff] = await this.db
      .select({ permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(
        and(
          eq(memberships.personId, scope.actorId),
          eq(memberships.organizationId, scope.organizationId),
        ),
      );
    const manage: Permission = "client_accounts.manage";
    if (!staff?.permissions.includes(manage)) throw new ForbiddenException();
  }

  private async find(organizationId: string, clientAccountId: string) {
    const [account] = await this.db
      .select()
      .from(clientAccounts)
      .where(
        and(
          eq(clientAccounts.id, clientAccountId),
          eq(clientAccounts.organizationId, organizationId),
        ),
      );
    if (!account) throw new NotFoundException("Client account not found");
    return account;
  }
}

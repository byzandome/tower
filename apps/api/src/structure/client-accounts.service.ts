import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { InvitationsService } from "../access/invitations.service.ts";
import type { Permission } from "../access/permissions.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { Database } from "../db/client.ts";
import type { ClientAccountKind } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";

type Scope = { organizationId: string; actorId: string };

export class ClientAccountsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly invitations: InvitationsService = inject(InvitationsService),
  ) {}

  async create(scope: Scope, input: { name: string; kind: ClientAccountKind }) {
    try {
      return await this.db.$transaction(async (tx) => {
        const account = await tx.clientAccounts.create({
          data: { organizationId: scope.organizationId, ...input },
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "client_account.created",
          subject: { type: "client_account", id: account.id },
        });
        return account;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("A client account with this name already exists");
      throw error;
    }
  }

  list(organizationId: string) {
    return this.db.clientAccounts.findMany({ where: { organizationId }, orderBy: { name: "asc" } });
  }

  /** One account with its Buildings and Members. Never returns another Organization's account. */
  async get(organizationId: string, clientAccountId: string) {
    const account = await this.find(organizationId, clientAccountId);
    const [links, memberRows] = await Promise.all([
      this.db.clientAccountBuildings.findMany({
        where: { clientAccountId },
        select: { building: { select: { id: true, name: true, type: true } } },
        orderBy: { building: { name: "asc" } },
      }),
      this.db.clientAccountMembers.findMany({
        where: { clientAccountId },
        select: { role: true, person: { select: { id: true, name: true } } },
        orderBy: { person: { name: "asc" } },
      }),
    ]);
    return {
      ...account,
      buildings: links.map((link) => link.building),
      members: memberRows.map((m) => ({
        personId: m.person.id,
        name: m.person.name,
        role: m.role,
      })),
    };
  }

  /** Replaces the set of Buildings the account consumes services in. */
  async setBuildings(scope: Scope, clientAccountId: string, buildingIds: string[]) {
    await this.find(scope.organizationId, clientAccountId);
    const unique = [...new Set(buildingIds)];
    if (unique.length > 0) {
      const found = await this.db.buildings.count({
        where: { organizationId: scope.organizationId, id: { in: unique } },
      });
      if (found !== unique.length) throw new NotFoundException("Building not found");
    }
    await this.db.$transaction(async (tx) => {
      await tx.clientAccountBuildings.deleteMany({ where: { clientAccountId } });
      if (unique.length > 0) {
        await tx.clientAccountBuildings.createMany({
          data: unique.map((buildingId) => ({
            organizationId: scope.organizationId,
            clientAccountId,
            buildingId,
          })),
        });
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
    await this.db.$transaction(async (tx) => {
      const member = await tx.clientAccountMembers.findFirst({
        where: { clientAccountId, personId },
      });
      if (!member) throw new BadRequestException("The person is not a member of this account");
      if (member.role === "owner") return;
      // Demote first: a partial unique index allows only one owner per account.
      await tx.clientAccountMembers.updateMany({
        where: { clientAccountId, role: "owner" },
        data: { role: "member" },
      });
      await tx.clientAccountMembers.update({ where: { id: member.id }, data: { role: "owner" } });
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
    await this.db.$transaction(async (tx) => {
      const member = await tx.clientAccountMembers.findFirst({
        where: { clientAccountId, personId },
      });
      if (!member) throw new NotFoundException("Member not found");
      if (member.role === "owner")
        throw new ConflictException("Transfer ownership before removing the Account Owner");
      await tx.clientAccountMembers.delete({ where: { id: member.id } });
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
    const owner = await this.db.clientAccountMembers.findFirst({
      where: { clientAccountId, personId: scope.actorId, role: "owner" },
      select: { id: true },
    });
    if (owner) return;
    const staff = await this.db.memberships.findFirst({
      where: { personId: scope.actorId, organizationId: scope.organizationId },
      select: { role: { select: { permissions: true } } },
    });
    const manage: Permission = "client_accounts.manage";
    if (!staff?.role.permissions.includes(manage)) throw new ForbiddenException();
  }

  private async find(organizationId: string, clientAccountId: string) {
    const account = await this.db.clientAccounts.findFirst({
      where: { id: clientAccountId, organizationId },
    });
    if (!account) throw new NotFoundException("Client account not found");
    return account;
  }
}

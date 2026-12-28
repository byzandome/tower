import { type Database, mustExist, type Tx } from "../db/client.ts";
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
import type { ClientAccountKind } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";
import { leasesPrivately, staffCan } from "../leasing/landlord.ts";

type Scope = { organizationId: string; actorId: string };

export class ClientAccountsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
    private readonly invitations: InvitationsService = inject(InvitationsService),
  ) {}

  async create(scope: Scope, input: { name: string; kind: ClientAccountKind }) {
    try {
      return await this.db.transaction(async (tx) => {
        const account = await tx.orm.public.ClientAccounts.create({
          organizationId: scope.organizationId,
          ...input,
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
    return this.db.orm.public.ClientAccounts.where({ organizationId })
      .orderBy((r) => r.name.asc())
      .all();
  }

  /** The same for whoever may read it: its Account Owner needs the Members to hand it over. */
  async read(scope: Scope, clientAccountId: string) {
    await this.assertCan(scope, clientAccountId, "client_accounts.view");
    return this.get(scope.organizationId, clientAccountId);
  }

  /** One account with its Buildings and Members. Never returns another Organization's account. */
  async get(organizationId: string, clientAccountId: string) {
    const account = await this.find(organizationId, clientAccountId);
    const [links, memberRows] = await Promise.all([
      this.db.orm.public.ClientAccountBuildings.where({ clientAccountId })
        .include("building", (r) => r.select("id", "name", "type"))
        .orderBy((r) => r.building.name.asc())
        .all(),
      this.db.orm.public.ClientAccountMembers.where({ clientAccountId })
        .select("role")
        .include("person", (r) => r.select("id", "name"))
        .orderBy((r) => r.person.name.asc())
        .all(),
    ]);
    return {
      ...account,
      buildings: links.map((link) => link.building),
      members: memberRows.map((m) => ({
        personId: m.person!.id,
        name: m.person!.name,
        role: m.role,
      })),
    };
  }

  /** Replaces the set of Buildings the account consumes services in. */
  async setBuildings(scope: Scope, clientAccountId: string, buildingIds: string[]) {
    await this.find(scope.organizationId, clientAccountId);
    const unique = [...new Set(buildingIds)];
    if (unique.length > 0) {
      const found = (
        await this.db.orm.public.Buildings.where({ organizationId: scope.organizationId })
          .where((r) => r.id.in(unique))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (found !== unique.length) throw new NotFoundException("Building not found");
    }
    await this.db.transaction(async (tx) => {
      await tx.orm.public.ClientAccountBuildings.where({ clientAccountId }).deleteAndCount();
      if (unique.length > 0) {
        await tx.orm.public.ClientAccountBuildings.createAndCount(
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

  /**
   * Makes an existing Member the Account Owner. Only the current one can hand the account over,
   * because it opens what the Organization may not see: the Leases and Expenses of sold Units.
   * Staff choose the first one, and only while there is nothing of the kind.
   */
  async setOwner(scope: Scope, clientAccountId: string, personId: string) {
    await this.assertCan(scope, clientAccountId, "client_accounts.manage");
    const change = async (tx: Tx) => {
      const owner = await tx.orm.public.ClientAccountMembers.where({
        clientAccountId,
        role: "owner",
      })
        .forUpdate()
        .first();
      if (owner ? owner.personId !== scope.actorId : await leasesPrivately(tx, clientAccountId))
        throw new ForbiddenException("Only the Account Owner can hand the account over");
      const member = await tx.orm.public.ClientAccountMembers.where({
        clientAccountId,
        personId,
      }).first();
      if (!member) throw new BadRequestException("The person is not a member of this account");
      if (member.role === "owner") return;
      // Demote first: a partial unique index allows only one owner per account.
      await tx.orm.public.ClientAccountMembers.where({
        clientAccountId,
        role: "owner",
      }).updateAndCount({ role: "member" });
      mustExist(
        await tx.orm.public.ClientAccountMembers.where({ id: member.id }).updateFirst({
          role: "owner",
        }),
      );
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "client_account.owner_changed",
        subject: { type: "client_account", id: clientAccountId },
        metadata: { ownerPersonId: personId },
      });
    };
    try {
      await this.db.transaction(change);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException("The account just got an owner");
      throw error;
    }
    return this.get(scope.organizationId, clientAccountId);
  }

  async invite(scope: Scope, clientAccountId: string, email: string) {
    await this.assertCan(scope, clientAccountId, "client_accounts.manage");
    return this.invitations.inviteToClientAccount({
      organizationId: scope.organizationId,
      clientAccountId,
      email,
      invitedBy: scope.actorId,
    });
  }

  async removeMember(scope: Scope, clientAccountId: string, personId: string) {
    await this.assertCan(scope, clientAccountId, "client_accounts.manage");
    await this.db.transaction(async (tx) => {
      const member = await tx.orm.public.ClientAccountMembers.where({
        clientAccountId,
        personId,
      }).first();
      if (!member) throw new NotFoundException("Member not found");
      if (member.role === "owner")
        throw new ConflictException("Transfer ownership before removing the Account Owner");
      mustExist(await tx.orm.public.ClientAccountMembers.where({ id: member.id }).deleteFirst());
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "client_account.member_removed",
        subject: { type: "client_account", id: clientAccountId },
        metadata: { personId },
      });
    });
  }

  /** The Account Owner or anyone holding the permission in the Organization. */
  private async assertCan(scope: Scope, clientAccountId: string, permission: Permission) {
    await this.find(scope.organizationId, clientAccountId);
    const owner = await this.db.orm.public.ClientAccountMembers.where({
      clientAccountId,
      personId: scope.actorId,
      role: "owner",
    })
      .select("id")
      .first();
    if (owner) return;
    if (!(await staffCan(this.db, scope, permission))) throw new ForbiddenException();
  }

  private async find(organizationId: string, clientAccountId: string) {
    const account = await this.db.orm.public.ClientAccounts.where({
      id: clientAccountId,
      organizationId,
    }).first();
    if (!account) throw new NotFoundException("Client account not found");
    return account;
  }
}

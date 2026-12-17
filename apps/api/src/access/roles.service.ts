import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, count, eq } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { invitations, memberships, people, roles } from "../db/schema/index.ts";
import { isPermission } from "./permissions.ts";

type Scope = { organizationId: string; actorId: string };
const UNIQUE_VIOLATION = "23505";

const isUniqueViolation = (error: unknown): boolean => {
  const cause = (error as { cause?: { code?: string }; code?: string }) ?? {};
  return (cause.cause?.code ?? cause.code) === UNIQUE_VIOLATION;
};

function checkPermissions(permissions: string[]) {
  const unknown = permissions.filter((p) => !isPermission(p));
  if (unknown.length > 0)
    throw new BadRequestException(`Unknown permissions: ${unknown.join(", ")}`);
  return [...new Set(permissions)].sort();
}

@Injectable()
export class RolesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  list(organizationId: string) {
    return this.db
      .select()
      .from(roles)
      .where(eq(roles.organizationId, organizationId))
      .orderBy(asc(roles.name));
  }

  async create(scope: Scope, input: { name: string; permissions: string[] }) {
    const permissions = checkPermissions(input.permissions);
    try {
      return await this.db.transaction(async (tx) => {
        const [role] = await tx
          .insert(roles)
          .values({ organizationId: scope.organizationId, name: input.name.trim(), permissions })
          .returning();
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "role.created",
          subject: { type: "role", id: role!.id },
          metadata: { permissions },
        });
        return role!;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("A role with this name already exists");
      throw error;
    }
  }

  /** Base roles follow the code catalog and cannot be edited here. */
  async update(scope: Scope, roleId: string, input: { name: string; permissions: string[] }) {
    const role = await this.find(scope.organizationId, roleId);
    if (role.isBase) throw new ConflictException("Base roles cannot be changed");
    const permissions = checkPermissions(input.permissions);
    try {
      return await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(roles)
          .set({ name: input.name.trim(), permissions })
          .where(eq(roles.id, roleId))
          .returning();
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "role.updated",
          subject: { type: "role", id: roleId },
          metadata: { permissions },
        });
        return updated!;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException("A role with this name already exists");
      throw error;
    }
  }

  async remove(scope: Scope, roleId: string) {
    const role = await this.find(scope.organizationId, roleId);
    if (role.isBase) throw new ConflictException("Base roles cannot be deleted");
    const [{ holders } = { holders: 0 }] = await this.db
      .select({ holders: count() })
      .from(memberships)
      .where(eq(memberships.roleId, roleId));
    const [{ pending } = { pending: 0 }] = await this.db
      .select({ pending: count() })
      .from(invitations)
      .where(eq(invitations.roleId, roleId));
    if (holders > 0 || pending > 0)
      throw new ConflictException("The role is still assigned or referenced by invitations");
    await this.db.transaction(async (tx) => {
      await tx.delete(roles).where(eq(roles.id, roleId));
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "role.deleted",
        subject: { type: "role", id: roleId },
      });
    });
  }

  members(organizationId: string) {
    return this.db
      .select({
        personId: people.id,
        name: people.name,
        email: people.email,
        roleId: memberships.roleId,
      })
      .from(memberships)
      .innerJoin(people, eq(people.id, memberships.personId))
      .where(eq(memberships.organizationId, organizationId))
      .orderBy(asc(people.name));
  }

  /** Never leaves the Organization without an Administrator. */
  async assign(scope: Scope, personId: string, roleId: string) {
    const role = await this.find(scope.organizationId, roleId);
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ roleId: memberships.roleId, isBase: roles.isBase })
        .from(memberships)
        .innerJoin(roles, eq(roles.id, memberships.roleId))
        .where(
          and(
            eq(memberships.organizationId, scope.organizationId),
            eq(memberships.personId, personId),
          ),
        )
        .for("update");
      if (!current) throw new NotFoundException("Member not found");
      if (current.roleId === roleId) return;
      if (current.isBase) {
        const [{ admins } = { admins: 0 }] = await tx
          .select({ admins: count() })
          .from(memberships)
          .where(
            and(
              eq(memberships.organizationId, scope.organizationId),
              eq(memberships.roleId, current.roleId),
            ),
          );
        if (admins <= 1)
          throw new ConflictException("The organization needs at least one administrator");
      }
      await tx
        .update(memberships)
        .set({ roleId: role.id })
        .where(
          and(
            eq(memberships.organizationId, scope.organizationId),
            eq(memberships.personId, personId),
          ),
        );
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "membership.role_changed",
        subject: { type: "person", id: personId },
        metadata: { roleId: role.id },
      });
    });
  }

  private async find(organizationId: string, roleId: string) {
    const [role] = await this.db
      .select()
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.organizationId, organizationId)));
    if (!role) throw new NotFoundException("Role not found");
    return role;
  }
}

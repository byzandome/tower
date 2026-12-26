import { type Database, mustExist } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException, ConflictException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import { isUniqueViolation } from "../db/errors.ts";
import { isPermission } from "./permissions.ts";

type Scope = { organizationId: string; actorId: string };
function checkPermissions(permissions: string[]) {
  const unknown = permissions.filter((p) => !isPermission(p));
  if (unknown.length > 0)
    throw new BadRequestException(`Unknown permissions: ${unknown.join(", ")}`);
  return [...new Set(permissions)].sort();
}

export class RolesService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  list(organizationId: string) {
    return this.db.orm.public.Roles.where({ organizationId })
      .orderBy((r) => r.name.asc())
      .all();
  }

  async create(scope: Scope, input: { name: string; permissions: string[] }) {
    const permissions = checkPermissions(input.permissions);
    try {
      return await this.db.transaction(async (tx) => {
        const role = await tx.orm.public.Roles.create({
          organizationId: scope.organizationId,
          name: input.name.trim(),
          permissions,
        });
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "role.created",
          subject: { type: "role", id: role.id },
          metadata: { permissions },
        });
        return role;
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
        const updated = mustExist(
          await tx.orm.public.Roles.where({ id: roleId }).updateFirst({
            name: input.name.trim(),
            permissions,
          }),
        );
        await this.audit.record(tx, {
          organizationId: scope.organizationId,
          actor: { kind: "person", personId: scope.actorId },
          action: "role.updated",
          subject: { type: "role", id: roleId },
          metadata: { permissions },
        });
        return updated;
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
    const holders = (
      await this.db.orm.public.Memberships.where({ roleId }).aggregate((agg) => ({
        total: agg.count(),
      }))
    ).total;
    const pending = (
      await this.db.orm.public.Invitations.where({ roleId }).aggregate((agg) => ({
        total: agg.count(),
      }))
    ).total;
    if (holders > 0 || pending > 0)
      throw new ConflictException("The role is still assigned or referenced by invitations");
    await this.db.transaction(async (tx) => {
      mustExist(await tx.orm.public.Roles.where({ id: roleId }).deleteFirst());
      await this.audit.record(tx, {
        organizationId: scope.organizationId,
        actor: { kind: "person", personId: scope.actorId },
        action: "role.deleted",
        subject: { type: "role", id: roleId },
      });
    });
  }

  async members(organizationId: string) {
    const rows = await this.db.orm.public.Memberships.where({ organizationId })
      .select("roleId")
      .include("person", (r) => r.select("id", "name", "email"))
      .orderBy((r) => r.person.name.asc())
      .all();
    return rows.map((row) => ({
      personId: row.person!.id,
      name: row.person!.name,
      email: row.person!.email,
      roleId: row.roleId,
    }));
  }

  /** Never leaves the Organization without an Administrator. */
  async assign(scope: Scope, personId: string, roleId: string) {
    const role = await this.find(scope.organizationId, roleId);
    await this.db.transaction(async (tx) => {
      const locked = tx.raw.sql`
        SELECT m.role_id AS "roleId", r.is_base AS "isBase"
        FROM memberships m JOIN roles r ON r.id = m.role_id
        WHERE m.organization_id = ${scope.organizationId}::uuid AND m.person_id = ${personId}::uuid
        FOR UPDATE`
        .returnsRow({ roleId: "pg/uuid@1", isBase: "pg/bool@1" })
        .build();
      const [current] = await tx.query(locked);
      if (!current) throw new NotFoundException("Member not found");
      if (current.roleId === roleId) return;
      if (current.isBase) {
        const admins = (
          await tx.orm.public.Memberships.where({
            organizationId: scope.organizationId,
            roleId: current.roleId,
          }).aggregate((agg) => ({ total: agg.count() }))
        ).total;
        if (admins <= 1)
          throw new ConflictException("The organization needs at least one administrator");
      }
      await tx.orm.public.Memberships.where({
        organizationId: scope.organizationId,
        personId,
      }).updateAndCount({ roleId: role.id });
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
    const role = await this.db.orm.public.Roles.where({ id: roleId, organizationId }).first();
    if (!role) throw new NotFoundException("Role not found");
    return role;
  }
}

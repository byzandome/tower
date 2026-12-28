import type { Permission } from "../access/permissions.ts";
import type { Database } from "../db/client.ts";
import { ownedAccounts } from "./units.service.ts";

type Scope = { organizationId: string; actorId: string };

export async function staffCan(db: Database, scope: Scope, permission: Permission) {
  const staff = await db.orm.public.Memberships.where({
    organizationId: scope.organizationId,
    personId: scope.actorId,
  })
    .include("role", (r) => r.select("permissions"))
    .first();
  return Boolean(staff?.role!.permissions.includes(permission));
}

/**
 * Whether the actor may act for a Unit Owner: Staff with `permission` for the Organization (null),
 * and only the Account Owner for a Client Account, whatever Staff may do elsewhere.
 */
export async function actsForOwner(
  db: Database,
  scope: Scope,
  ownerAccountId: string | null,
  permission: Permission,
) {
  return ownerAccountId
    ? (await ownedAccounts(db, scope.actorId)).includes(ownerAccountId)
    : staffCan(db, scope, permission);
}

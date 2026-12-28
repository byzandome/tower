import type { Permission } from "../access/permissions.ts";
import type { Database, Executor } from "../db/client.ts";

type Scope = { organizationId: string; actorId: string };

/** The Client Accounts a Person administers, in any Organization. */
export async function ownedAccounts(db: Database, personId: string) {
  const rows = await db.orm.public.ClientAccountMembers.where({ personId, role: "owner" })
    .select("clientAccountId")
    .all();
  return rows.map((r) => r.clientAccountId);
}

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

/**
 * Whether the account has leased from a private owner. Its Account Owner sees that Lease, so Staff
 * may not choose who that is: the landlord invites them.
 */
export async function leasesPrivately(db: Executor, accountId: string) {
  const lease = await db.orm.public.Leases.where({ lesseeAccountId: accountId })
    .where((r) => r.landlordAccountId.isNotNull())
    .select("id")
    .first();
  return Boolean(lease);
}

import { or } from "@prisma/orm-postgres/orm-client";
import type { Tx } from "../db/client.ts";

/** Lets a Client Account use the services of a Building, if it could not already. */
export async function linkToBuilding(
  tx: Tx,
  organizationId: string,
  clientAccountId: string,
  buildingId: string,
) {
  await tx.orm.public.ClientAccountBuildings.createAndCount(
    [{ organizationId, clientAccountId, buildingId }],
    { onConflict: "skip" },
  );
}

/**
 * Takes the Building away from an account that no longer owns or leases anything there, so whoever
 * moved out cannot keep reserving its common areas. `today` is the Building's calendar day.
 */
export async function closeBuildingAccess(
  tx: Tx,
  clientAccountId: string,
  buildingId: string,
  today: string,
) {
  const owns = await tx.orm.public.Units.where({ buildingId, ownerAccountId: clientAccountId })
    .select("id")
    .first();
  if (owns) return;
  const leases = await tx.orm.public.Leases.where({ lesseeAccountId: clientAccountId })
    .where((r) => r.unit.some({ buildingId }))
    .where((r) => or(r.endedOn.isNull(), r.endedOn.gte(today)))
    .select("id")
    .first();
  if (leases) return;
  await tx.orm.public.ClientAccountBuildings.where({
    clientAccountId,
    buildingId,
  }).deleteAndCount();
}

/** The wanted name or, when another account of the Organization has it, the same with a number. */
export async function freeAccountName(tx: Tx, organizationId: string, wanted: string) {
  const rows = await tx.orm.public.ClientAccounts.where({ organizationId }).select("name").all();
  const names = new Set(rows.map((account) => account.name));
  let name = wanted;
  for (let n = 2; names.has(name); n++) name = `${wanted} ${n}`;
  return name;
}

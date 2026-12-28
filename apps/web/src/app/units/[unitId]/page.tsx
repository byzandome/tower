import { load, localeOf, session, translator } from "@tower/zone";
import { Facts, type Lease, styles, type Unit, UnitLeases } from "@tower/zone/ui";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ unitId: string }> };

/** A Unit as its owner sees it: they lease it out themselves. */
export default async function OwnedUnit({ params }: Props) {
  const { unitId } = await params;
  const here = `/units/${unitId}`;
  const [units, leases] = await Promise.all([
    load<(Unit & { building: { name: string } })[]>("/me/units", here),
    load<Lease[]>("/me/leases", here),
  ]);
  const unit = units.find(({ id }) => id === unitId);
  if (!unit) notFound();
  const locale = await localeOf(await session());
  const t = translator(locale);
  // Who leased from this owner before can do it again without an Invitation.
  const known = new Map(
    leases
      .filter((lease) => lease.landlord?.id === unit.ownerAccount?.id)
      .map(({ lessee }) => [lessee.id, lessee]),
  );
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <h1>{unit.name}</h1>
        <p>{unit.building.name}</p>
      </div>
      <Facts
        items={[
          [t("units.kind"), t(`units.kind.${unit.kind}`)],
          ...(unit.cadastralReference
            ? [[t("units.cadastral"), unit.cadastralReference] as [string, string]]
            : []),
        ]}
      />
      <UnitLeases
        t={t}
        locale={locale}
        unit={unit}
        leases={leases.filter(
          (lease) => lease.unit.id === unitId && lease.landlord?.id === unit.ownerAccount?.id,
        )}
        accounts={[...known.values()]}
        canManage
      />
    </div>
  );
}

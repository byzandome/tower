import { load, localeOf, session, translator } from "@tower/zone";
import {
  type Expense,
  Facts,
  type Lease,
  styles,
  type Unit,
  UnitLeases,
  YearExpenses,
  yearOf,
} from "@tower/zone/ui";
import { notFound } from "next/navigation";
import { type Meter, MetersSummary } from "../../../lib/meters.tsx";

type Props = {
  params: Promise<{ unitId: string }>;
  searchParams: Promise<{ year?: string | string[] }>;
};

/** A Unit as its owner sees it: they lease it out themselves. */
export default async function OwnedUnit({ params, searchParams }: Props) {
  const year = yearOf((await searchParams).year);
  const { unitId } = await params;
  const here = `/units/${unitId}`;
  const [units, leases, expenses, meters] = await Promise.all([
    load<(Unit & { building: { name: string } })[]>("/me/units", here),
    load<Lease[]>("/me/leases", here),
    load<Expense[]>("/me/expenses", here),
    load<Meter[]>("/me/meters", here),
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
  const own = leases.filter(
    (lease) => lease.unit.id === unitId && lease.landlord?.id === unit.ownerAccount?.id,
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
        leases={own}
        accounts={[...known.values()]}
        canManage
      />
      <YearExpenses
        t={t}
        locale={locale}
        place={{ organizationId: unit.organizationId, buildingId: unit.buildingId, unitId }}
        year={year}
        expenses={expenses.filter(
          (expense) =>
            expense.as === "owner" &&
            expense.unit?.id === unitId &&
            expense.issuedOn.startsWith(`${year}-`),
        )}
        bearers={own}
        canManage
        yearHref={(other) => `${here}?year=${other}#expenses`}
      />
      <MetersSummary t={t} locale={locale} unitId={unitId} meters={meters} holds />
    </div>
  );
}

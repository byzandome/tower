import { type Expense, type Lease, styles, YearExpenses, yearOf } from "@tower/zone/ui";
import Link from "next/link";
import { type Building, workplace } from "../../../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string; buildingId: string }>;
  searchParams: Promise<{ year?: string | string[] }>;
};

/** What a building cost in a year: its own Expenses and those of the Units the Organization owns. */
export default async function BuildingExpenses({ params, searchParams }: Props) {
  const { organizationId, buildingId } = await params;
  const year = yearOf((await searchParams).year);
  const here = `/buildings/${buildingId}/expenses`;
  const { can, read, locale, t } = await workplace(organizationId, here);
  const [building, expenses, leases] = await Promise.all([
    read<Building>(`/buildings/${buildingId}`),
    read<Expense[]>(`/expenses?buildingId=${buildingId}&year=${year}`),
    can("leases.view") ? read<Lease[]>(`/leases?buildingId=${buildingId}`) : [],
  ]);
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <p>
          <Link
            className={styles.quiet}
            href={`/organizations/${organizationId}/buildings/${buildingId}`}
          >
            {building.name}
          </Link>
        </p>
        <h1>{t("expense.all")}</h1>
      </div>
      <YearExpenses
        t={t}
        locale={locale}
        place={{ organizationId, buildingId }}
        year={year}
        expenses={expenses}
        bearers={leases}
        canManage={can("expenses.manage")}
        path={`/admin/organizations/${organizationId}${here}`}
        showUnit
      />
      {expenses.length > 0 && (
        <p>
          <a
            href={`/api/organizations/${organizationId}/reports/expenses.csv?from=${year}-01-01&to=${year}-12-31&buildingId=${buildingId}`}
            download
          >
            {t("expense.csv")}
          </a>
        </p>
      )}
    </div>
  );
}

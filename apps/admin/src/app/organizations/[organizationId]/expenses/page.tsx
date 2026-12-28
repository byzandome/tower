import {
  type Expense,
  EXPENSE_KINDS,
  ExpenseDetail,
  Field,
  formatEuros,
  type Lease,
  NewExpense,
  Select,
  styles,
  type Unit,
} from "@tower/zone/ui";
import Link from "next/link";
import admin from "../../../../lib/admin.module.css";
import { type ExpenseRow, ExpensesTable } from "../../../../lib/expenses-table.tsx";
import { Filters } from "../../../../lib/filters.tsx";
import { PlacePicker } from "../../../../lib/place-picker.tsx";
import { omit, type Query, readQuery, withQuery } from "../../../../lib/query.ts";
import { SidePanel } from "../../../../lib/side-panel.tsx";
import { type Found, kindOptions, PageHead, Results } from "../../../../lib/table.tsx";
import { type Building, workplace } from "../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FILTERS = ["q", "buildingId", "kind", "from", "to", "paid", "borneBy"];

type Place = Awaited<ReturnType<typeof workplace>>;

export default async function Expenses({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await readQuery(searchParams, [...FILTERS, "sort", "open", "place"]);
  const place = await workplace(organizationId, "/expenses");
  const { can, read, locale, t } = place;
  const path = `/organizations/${organizationId}/expenses`;
  const asked = omit(query, "open", "place");
  const [found, buildings] = await Promise.all([
    read<
      Found<ExpenseRow> & {
        totals: { amountCents: number; pendingCents: number; lesseeCents: number };
      }
    >(withQuery("/portfolio/expenses", asked, {})),
    can("buildings.view") ? read<Building[]>("/buildings") : [],
  ]);
  const filtered = FILTERS.some((name) => query[name]);
  const cleared = omit(query, ...FILTERS);
  const all = { value: "", label: t("table.all") };
  const close = {
    href: withQuery(path, query, { open: undefined, place: undefined }),
    label: t("table.close"),
  };
  const sum = (label: string, amount: number) => `${label} ${formatEuros(locale, amount)}`;
  return (
    <div className={query.open ? admin.split : undefined}>
      <div className={admin.page}>
        <PageHead title={t("expenses.title")}>
          {found.total > 0 && (
            <a
              href={`/api/organizations/${organizationId}${withQuery("/portfolio/expenses.csv", asked, {})}`}
              download
            >
              {t("table.csv")}
            </a>
          )}
          {can("expenses.manage") && can("units.view") && (
            <Link className={styles.button} href={withQuery(path, query, { open: "new" })}>
              {t("expense.add")}
            </Link>
          )}
        </PageHead>
        <Filters path={path} keep={cleared} values={query}>
          <Field label={t("table.search")} name="q" type="search" defaultValue={query.q} />
          <Select
            label={t("table.building")}
            name="buildingId"
            defaultValue={query.buildingId}
            options={[all, ...buildings.map(({ id, name }) => ({ value: id, label: name }))]}
          />
          <Select
            label={t("expense.kind")}
            name="kind"
            defaultValue={query.kind}
            options={[all, ...kindOptions(EXPENSE_KINDS, (kind) => t(`expense.kind.${kind}`))]}
          />
          <Field label={t("table.from")} name="from" type="date" defaultValue={query.from} />
          <Field label={t("table.to")} name="to" type="date" defaultValue={query.to} />
          <Select
            label={t("expense.payment")}
            name="paid"
            defaultValue={query.paid}
            options={[
              all,
              { value: "false", label: t("expense.pending") },
              { value: "true", label: t("expense.paid") },
            ]}
          />
          <Select
            label={t("expense.borne_by")}
            name="borneBy"
            defaultValue={query.borneBy}
            options={[
              all,
              { value: "owner", label: t("expense.borne_by.owner") },
              { value: "lessee", label: t("expense.borne_by.lessee") },
            ]}
          />
        </Filters>
        <ExpensesTable
          locale={locale}
          organizationId={organizationId}
          canManage={can("expenses.manage")}
          path={path}
          query={query}
          source={`/organizations/${organizationId}${withQuery("/portfolio/expenses", asked, {})}`}
          found={found}
          filtered={filtered}
          summary={
            <Results
              t={t}
              total={found.total}
              facts={[
                sum(t("expense.total"), found.totals.amountCents),
                sum(t("expense.total.pending"), found.totals.pendingCents),
                sum(t("expense.total.lessee"), found.totals.lesseeCents),
              ]}
              clear={filtered ? withQuery(path, cleared, {}) : undefined}
            />
          }
        />
      </div>
      {query.open && (
        <SidePanel key={query.open} title={t("expenses.title")} close={close}>
          {query.open === "new" ? (
            <Add place={place} buildings={buildings} path={path} query={query} />
          ) : (
            <Open place={place} id={query.open} />
          )}
        </SidePanel>
      )}
    </div>
  );
}

async function Open({ place, id }: { place: Place; id: string }) {
  const { can, find, read, locale, t } = place;
  const expense = await find<Expense>(`/expenses/${encodeURIComponent(id)}`);
  if (!expense) return <p>{t("table.gone")}</p>;
  const leases =
    expense.unit && can("leases.view")
      ? await read<Lease[]>(`/leases?unitId=${expense.unit.id}`)
      : [];
  return (
    <>
      <div>
        <h2 className={admin.panelTitle}>
          {t(`expense.kind.${expense.kind}`)}, {formatEuros(locale, expense.amountCents)}
        </h2>
        <p className={styles.soft}>
          {expense.building.name}, {expense.unit?.name ?? t("expense.whole_building")}
        </p>
      </div>
      <ExpenseDetail
        t={t}
        locale={locale}
        expense={expense}
        bearers={leases}
        canManage={can("expenses.manage")}
      />
    </>
  );
}

async function Add(props: { place: Place; buildings: Building[]; path: string; query: Query }) {
  const { buildings, path, query } = props;
  const { organization, can, read, t } = props.place;
  // What happens in a sold Unit is its owner's, so it is not offered.
  const units = (await read<Unit[]>("/units")).filter((unit) => !unit.ownerAccount);
  const unit = units.find(({ id }) => id === query.place);
  const buildingId = unit?.buildingId ?? buildings.find(({ id }) => id === query.place)?.id;
  const leases = unit && can("leases.view") ? await read<Lease[]>(`/leases?unitId=${unit.id}`) : [];
  const to = (id: string) => withQuery(path, query, { place: id });
  return (
    <>
      <h2 className={admin.panelTitle}>{t("expense.add")}</h2>
      <PlacePicker
        label={t("expense.place")}
        placeholder={t("expense.place.choose")}
        value={buildingId ? to(unit?.id ?? buildingId) : undefined}
        groups={buildings.map((building) => ({
          label: building.name,
          options: [
            { label: `${building.name}: ${t("expense.whole_building")}`, href: to(building.id) },
            ...units
              .filter((unit) => unit.buildingId === building.id)
              .map((unit) => ({ label: `${building.name}: ${unit.name}`, href: to(unit.id) })),
          ],
        }))}
      />
      {buildingId && (
        <NewExpense
          key={query.place}
          t={t}
          place={{ organizationId: organization.id, buildingId, unitId: unit?.id }}
          bearers={leases}
        />
      )}
    </>
  );
}

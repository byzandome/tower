import { Field, formatEuros, Select, styles } from "@tower/zone/ui";
import Link from "next/link";
import admin from "../../../../lib/admin.module.css";
import { Filters } from "../../../../lib/filters.tsx";
import { type LeaseRow, LeasesTable } from "../../../../lib/leases-table.tsx";
import { omit, readQuery, withQuery } from "../../../../lib/query.ts";
import { type Found, PageHead, Results } from "../../../../lib/table.tsx";
import { UnitPanel } from "../../../../lib/unit-panel.tsx";
import { type Building, workplace } from "../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FILTERS = ["q", "buildingId", "state", "endsWithinDays", "joined"];

export default async function Leases({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await readQuery(searchParams, [...FILTERS, "sort", "open", "year"]);
  const place = await workplace(organizationId, "/leases");
  const { can, read, locale, t } = place;
  const home = `/organizations/${organizationId}`;
  const path = `${home}/leases`;
  const asked = withQuery("/portfolio/leases", omit(query, "open", "year"), {});
  const [found, buildings] = await Promise.all([
    read<Found<LeaseRow> & { totals: { rentCents: number } }>(asked),
    can("buildings.view") ? read<Building[]>("/buildings") : [],
  ]);
  const filtered = FILTERS.some((name) => query[name]);
  const cleared = omit(query, ...FILTERS);
  const all = { value: "", label: t("table.all") };
  return (
    <div className={query.open ? admin.split : undefined}>
      <div className={admin.page}>
        <PageHead title={t("leases.title")}>
          {can("leases.manage") && can("units.view") && (
            <Link className={styles.button} href={`${home}/units?state=vacant`}>
              {t("leases.new")}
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
            label={t("table.state")}
            name="state"
            defaultValue={query.state}
            options={[
              all,
              ...(["in_force", "upcoming", "ended"] as const).map((value) => ({
                value,
                label: t(`lease.state.${value}`),
              })),
            ]}
          />
          <Select
            label={t("leases.ends")}
            name="endsWithinDays"
            defaultValue={query.endsWithinDays}
            options={[all, { value: "90", label: t("leases.ends.soon") }]}
          />
          <Select
            label={t("leases.invitation")}
            name="joined"
            defaultValue={query.joined}
            options={[
              all,
              { value: "false", label: t("leases.invitation.pending") },
              { value: "true", label: t("leases.invitation.accepted") },
            ]}
          />
        </Filters>
        <LeasesTable
          locale={locale}
          path={path}
          query={query}
          source={`/organizations/${organizationId}${asked}`}
          found={found}
          filtered={filtered}
          summary={
            <Results
              t={t}
              total={found.total}
              facts={[t("leases.total", { amount: formatEuros(locale, found.totals.rentCents) })]}
              clear={filtered ? withQuery(path, cleared, {}) : undefined}
            />
          }
        />
      </div>
      {query.open && can("units.view") && (
        <UnitPanel place={place} unitId={query.open} path={path} query={query} />
      )}
    </div>
  );
}

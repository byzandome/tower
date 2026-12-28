import { ApiForm, Field, formMessages, Select, styles, UNIT_KINDS } from "@tower/zone/ui";
import Link from "next/link";
import admin from "../../../../lib/admin.module.css";
import { Filters } from "../../../../lib/filters.tsx";
import { PlacePicker } from "../../../../lib/place-picker.tsx";
import { omit, readQuery, withQuery } from "../../../../lib/query.ts";
import { SidePanel } from "../../../../lib/side-panel.tsx";
import { type Found, kindOptions, PageHead, Results } from "../../../../lib/table.tsx";
import { UnitFields } from "../../../../lib/unit-fields.tsx";
import { type UnitRow, UnitsTable } from "../../../../lib/units-table.tsx";
import { UnitPanel } from "../../../../lib/unit-panel.tsx";
import { type Building, type Floor, workplace } from "../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FILTERS = ["q", "buildingId", "kind", "state"];

export default async function Units({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await readQuery(searchParams, [...FILTERS, "sort", "open", "place", "year"]);
  const place = await workplace(organizationId, "/units");
  const { can, read, locale, t } = place;
  const path = `/organizations/${organizationId}/units`;
  const asked = withQuery("/portfolio/units", omit(query, "open", "place", "year"), {});
  const [found, buildings] = await Promise.all([
    read<Found<UnitRow>>(asked),
    read<Building[]>("/buildings"),
  ]);
  const filtered = FILTERS.some((name) => query[name]);
  const cleared = omit(query, ...FILTERS);
  return (
    <div className={query.open ? admin.split : undefined}>
      <div className={admin.page}>
        <PageHead title={t("units.title")}>
          {can("units.manage") && (
            <Link
              className={styles.button}
              href={withQuery(path, query, { open: "new", place: query.buildingId })}
            >
              {t("units.add")}
            </Link>
          )}
        </PageHead>
        <Filters path={path} keep={cleared} values={query}>
          <Field label={t("table.search")} name="q" type="search" defaultValue={query.q} />
          <Select
            label={t("table.building")}
            name="buildingId"
            defaultValue={query.buildingId}
            options={[
              { value: "", label: t("table.all") },
              ...buildings.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
          <Select
            label={t("table.state")}
            name="state"
            defaultValue={query.state}
            options={[
              { value: "", label: t("table.all") },
              ...(can("leases.view")
                ? (["leased", "vacant", "sold"] as const)
                : (["sold"] as const)
              ).map((value) => ({ value, label: t(`units.state.${value}`) })),
            ]}
          />
          <Select
            label={t("units.kind")}
            name="kind"
            defaultValue={query.kind}
            options={[
              { value: "", label: t("table.all") },
              ...kindOptions(UNIT_KINDS, (kind) => t(`units.kind.${kind}`)),
            ]}
          />
        </Filters>
        <UnitsTable
          locale={locale}
          leases={can("leases.view")}
          path={path}
          query={query}
          source={`/organizations/${organizationId}${asked}`}
          found={found}
          filtered={filtered}
          summary={
            <Results
              t={t}
              total={found.total}
              clear={filtered ? withQuery(path, cleared, {}) : undefined}
            />
          }
        />
      </div>
      {query.open === "new" ? (
        <NewUnit place={place} buildings={buildings} path={path} query={query} />
      ) : (
        query.open && <UnitPanel place={place} unitId={query.open} path={path} query={query} />
      )}
    </div>
  );
}

async function NewUnit(props: {
  place: Awaited<ReturnType<typeof workplace>>;
  buildings: Building[];
  path: string;
  query: Record<string, string>;
}) {
  const { path, query, buildings } = props;
  const { organization, t, find } = props.place;
  const building =
    query.place &&
    (await find<Building & { floors: Floor[] }>(`/buildings/${encodeURIComponent(query.place)}`));
  const to = (id: string) => withQuery(path, query, { place: id });
  return (
    <SidePanel
      title={t("units.add")}
      close={{
        href: withQuery(path, query, { open: undefined, place: undefined }),
        label: t("table.close"),
      }}
    >
      <h2 className={admin.panelTitle}>{t("units.add")}</h2>
      <PlacePicker
        label={t("units.place")}
        placeholder={t("buildings.choose")}
        value={building ? to(building.id) : undefined}
        groups={[
          {
            label: t("buildings.title"),
            options: buildings.map(({ id, name }) => ({ label: name, href: to(id) })),
          },
        ]}
      />
      {building && (
        <ApiForm
          key={building.id}
          method="POST"
          action={`/organizations/${organization.id}/units`}
          submit={t("units.add")}
          messages={formMessages(t, "units.conflict")}
        >
          <input type="hidden" name="buildingId" value={building.id} />
          <div className={styles.fields}>
            <UnitFields t={t} floors={building.floors} />
          </div>
        </ApiForm>
      )}
    </SidePanel>
  );
}

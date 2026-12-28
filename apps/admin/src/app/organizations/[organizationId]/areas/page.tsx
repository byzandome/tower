import { Disclosure, Select, styles } from "@tower/zone/ui";
import Link from "next/link";
import admin from "../../../../lib/admin.module.css";
import { AreaForm, SpaceForm } from "../../../../lib/area-form.tsx";
import type { Area } from "../../../../lib/areas.ts";
import { AreasTable } from "../../../../lib/areas-table.tsx";
import { Filters } from "../../../../lib/filters.tsx";
import { omit, readQuery, withQuery } from "../../../../lib/query.ts";
import { SidePanel } from "../../../../lib/side-panel.tsx";
import { PageHead, Results } from "../../../../lib/table.tsx";
import { type Building, type BuildingDetail, workplace } from "../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** What can be reserved in the Buildings, and under which rules. */
export default async function Areas({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await readQuery(searchParams, ["buildingId", "open"]);
  const place = await workplace(organizationId, "/areas");
  const { can, read, locale, t } = place;
  const path = `/organizations/${organizationId}/areas`;
  const [services, buildings] = await Promise.all([
    read<Area[]>(withQuery("/services", { buildingId: query.buildingId ?? "" }, {})),
    can("buildings.view") ? read<Building[]>("/buildings") : [],
  ]);
  const rows = services
    .filter((service) => service.reservable)
    .map((service) => ({
      ...service,
      building: buildings.find(({ id }) => id === service.buildingId)?.name ?? "",
    }));
  const canManage = can("catalog.manage");
  const adding = query.open === "new" && canManage && buildings.length > 0;
  const opened = query.open === "new" ? undefined : rows.find(({ id }) => id === query.open);
  const beside = adding || (query.open && query.open !== "new");
  const close = { href: withQuery(path, query, { open: undefined }), label: t("table.close") };
  return (
    <div className={beside ? admin.split : undefined}>
      <div className={admin.page}>
        <PageHead title={t("areas.title")}>
          {canManage && buildings.length > 0 && (
            <Link className={styles.button} href={withQuery(path, query, { open: "new" })}>
              {t("areas.add")}
            </Link>
          )}
        </PageHead>
        <Filters path={path} keep={{}} values={query}>
          <Select
            label={t("table.building")}
            name="buildingId"
            defaultValue={query.buildingId}
            options={[
              { value: "", label: t("table.all") },
              ...buildings.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        </Filters>
        <AreasTable
          locale={locale}
          path={path}
          query={query}
          found={{ rows, total: rows.length }}
          filtered={Boolean(query.buildingId)}
          summary={
            <Results
              t={t}
              total={rows.length}
              clear={query.buildingId ? withQuery(path, omit(query, "buildingId"), {}) : undefined}
            />
          }
        />
      </div>
      {adding && (
        <SidePanel key="new" title={t("areas.add")} close={close}>
          <h2 className={admin.panelTitle}>{t("areas.add")}</h2>
          <AreaForm
            locale={locale}
            organizationId={organizationId}
            buildings={buildings}
            path={path}
            query={query}
          />
        </SidePanel>
      )}
      {!adding && beside && (
        <SidePanel key={query.open} title={opened?.name ?? t("areas.title")} close={close}>
          {opened ? (
            <Opened place={place} area={opened} path={path} query={query} />
          ) : (
            <p>{t("table.gone")}</p>
          )}
        </SidePanel>
      )}
    </div>
  );
}

async function Opened(props: {
  place: Awaited<ReturnType<typeof workplace>>;
  area: Area & { building: string };
  path: string;
  query: Record<string, string>;
}) {
  const { area, path, query } = props;
  const { organization, can, read, locale, t } = props.place;
  const home = `/organizations/${organization.id}`;
  const building = can("buildings.view")
    ? await read<BuildingDetail>(`/buildings/${area.buildingId}`)
    : undefined;
  const canManage = can("catalog.manage");
  const action = `${home}/services/${area.id}/resources`;
  const seats = (capacity: number) =>
    capacity > 1
      ? t("areas.capacity.shared", { seats: String(capacity) })
      : t("areas.capacity.whole");
  return (
    <>
      <div>
        <h2 className={admin.panelTitle}>{area.name}</h2>
        {building && <Link href={`${home}/buildings/${building.id}`}>{building.name}</Link>}
      </div>
      {building?.openingHours.length === 0 && (
        <p role="note" className={styles.alert}>
          {t("areas.no_hours")}{" "}
          <Link href={`${home}/buildings/${building.id}#hours`}>{t("areas.no_hours.set")}</Link>
        </p>
      )}
      {can("reservations.view") && (
        <p>
          <Link href={`${home}/reservations?serviceId=${area.id}`}>{t("areas.reservations")}</Link>
        </p>
      )}
      {canManage && (
        <AreaForm
          locale={locale}
          organizationId={organization.id}
          buildings={[]}
          area={area}
          path={path}
          query={query}
        />
      )}
      <section>
        <h3>{t("areas.spaces")}</h3>
        <p className={styles.soft}>{t("areas.spaces.explain")}</p>
        <div className={styles.actions}>
          {area.resources.map((space) =>
            canManage ? (
              <Disclosure
                key={space.id}
                label={[space.name, seats(space.capacity), !space.active && t("areas.active.no")]
                  .filter(Boolean)
                  .join(", ")}
              >
                <SpaceForm locale={locale} action={action} space={space} />
              </Disclosure>
            ) : (
              <p key={space.id}>
                {space.name}, {seats(space.capacity)}
              </p>
            ),
          )}
          {canManage && (
            <Disclosure label={t("areas.spaces.add")}>
              <SpaceForm locale={locale} action={action} />
            </Disclosure>
          )}
        </div>
      </section>
    </>
  );
}

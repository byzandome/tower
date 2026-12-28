import { ApiForm, Field, formMessages, Select, styles } from "@tower/zone/ui";
import Link from "next/link";
import admin from "../../../../lib/admin.module.css";
import { BuildingsTable } from "../../../../lib/buildings-table.tsx";
import { readQuery, withQuery } from "../../../../lib/query.ts";
import { SidePanel } from "../../../../lib/side-panel.tsx";
import { PageHead, Results } from "../../../../lib/table.tsx";
import { type Building, type BuildingRow, workplace } from "../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Buildings({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await readQuery(searchParams, ["open"]);
  const { can, read, locale, t } = await workplace(organizationId, "/buildings");
  const path = `/organizations/${organizationId}/buildings`;
  const [buildings, counted] = await Promise.all([
    read<Building[]>("/buildings"),
    can("units.view") ? read<BuildingRow[]>("/portfolio/buildings") : [],
  ]);
  const rows = buildings.map((building) => ({
    ...building,
    counts: counted.find(({ id }) => id === building.id),
  }));
  return (
    <div className={query.open === "new" ? admin.split : undefined}>
      <div className={admin.page}>
        <PageHead title={t("buildings.title")}>
          {can("buildings.manage") && (
            <Link className={styles.button} href={withQuery(path, query, { open: "new" })}>
              {t("buildings.add")}
            </Link>
          )}
        </PageHead>
        <BuildingsTable
          locale={locale}
          leases={can("leases.view")}
          path={path}
          query={query}
          found={{ rows, total: rows.length }}
          filtered={false}
          summary={<Results t={t} total={rows.length} />}
        />
      </div>
      {query.open === "new" && can("buildings.manage") && (
        <SidePanel
          title={t("buildings.add")}
          close={{ href: withQuery(path, query, { open: undefined }), label: t("table.close") }}
        >
          <h2 className={admin.panelTitle}>{t("buildings.add")}</h2>
          <ApiForm
            method="POST"
            action={`/organizations/${organizationId}/buildings`}
            submit={t("buildings.add")}
            messages={formMessages(t, "buildings.conflict")}
          >
            <div className={styles.fields}>
              <Field label={t("common.name")} name="name" required maxLength={120} />
              <Select
                label={t("buildings.type")}
                name="type"
                options={(["residential", "office"] as const).map((value) => ({
                  value,
                  label: t(`buildings.type.${value}`),
                }))}
              />
              <Field
                label={t("buildings.time_zone")}
                name="timeZone"
                required
                defaultValue="Europe/Madrid"
              />
            </div>
          </ApiForm>
        </SidePanel>
      )}
    </div>
  );
}

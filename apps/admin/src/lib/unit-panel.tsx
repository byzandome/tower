import type { Unit } from "@tower/zone/ui";
import { yearOf } from "@tower/zone/ui";
import Link from "next/link";
import styles from "./admin.module.css";
import { type Query, withQuery } from "./query.ts";
import { SidePanel } from "./side-panel.tsx";
import { UnitDetail } from "./unit-detail.tsx";
import type { Building, workplace } from "./workplace.ts";

/** A Unit opened from a table. */
export async function UnitPanel(props: {
  place: Awaited<ReturnType<typeof workplace>>;
  unitId: string;
  path: string;
  query: Query;
}) {
  const { place, path, query } = props;
  const { t, organization } = place;
  const close = {
    href: withQuery(path, query, { open: undefined, year: undefined }),
    label: t("table.close"),
  };
  const unit = await place.find<Unit>(`/units/${encodeURIComponent(props.unitId)}`);
  if (!unit)
    return (
      <SidePanel title={t("units.unit")} close={close}>
        <p>{t("table.gone")}</p>
      </SidePanel>
    );
  const building = await place.read<Building>(`/buildings/${unit.buildingId}`);
  return (
    <SidePanel key={unit.id} title={unit.name} close={close}>
      <div>
        <h2 className={styles.panelTitle}>{unit.name}</h2>
        <Link href={`/organizations/${organization.id}/buildings/${building.id}`}>
          {building.name}
        </Link>
      </div>
      <UnitDetail
        place={place}
        unit={unit}
        year={yearOf(query.year)}
        yearHref={(year) => `/admin${withQuery(path, query, { year: `${year}` })}`}
      />
    </SidePanel>
  );
}

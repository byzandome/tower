import { styles, type Unit, yearOf } from "@tower/zone/ui";
import Link from "next/link";
import { UnitDetail } from "../../../../../lib/unit-detail.tsx";
import { type Building, workplace } from "../../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string; unitId: string }>;
  searchParams: Promise<{ year?: string | string[] }>;
};

export default async function UnitPage({ params, searchParams }: Props) {
  const { organizationId, unitId } = await params;
  const place = await workplace(organizationId, `/units/${unitId}`);
  const unit = await place.read<Unit>(`/units/${unitId}`);
  const building = await place.read<Building>(`/buildings/${unit.buildingId}`);
  const home = `/organizations/${organizationId}`;
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <p>
          <Link className={styles.quiet} href={`${home}/buildings/${building.id}`}>
            {building.name}
          </Link>
        </p>
        <h1>{unit.name}</h1>
      </div>
      <UnitDetail
        place={place}
        unit={unit}
        year={yearOf((await searchParams).year)}
        yearHref={(year) => `/admin${home}/units/${unitId}?year=${year}#expenses`}
      />
    </div>
  );
}

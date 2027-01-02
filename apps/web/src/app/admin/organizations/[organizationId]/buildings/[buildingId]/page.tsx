import { type Locale, translator } from "@/shared";
import {
  ApiForm,
  Disclosure,
  Field,
  formatDay,
  formMessages,
  type Lease,
  styles,
  type Unit,
  Window,
} from "@/shared/ui";
import Link from "next/link";
import { UnitFields } from "@/admin/unit-fields.tsx";
import { Closures, OpeningHours } from "@/admin/opening-hours.tsx";
import { type BuildingDetail, workplace } from "@/admin/workplace.ts";

type Props = { params: Promise<{ organizationId: string; buildingId: string }> };

/** The building as its facade: one row per floor and one window per Unit. */
export default async function BuildingPage({ params }: Props) {
  const { organizationId, buildingId } = await params;
  const { can, read, locale, t } = await workplace(organizationId, `/buildings/${buildingId}`);
  const [building, units, leases] = await Promise.all([
    read<BuildingDetail>(`/buildings/${buildingId}`),
    read<Unit[]>(`/units?buildingId=${buildingId}`),
    can("leases.view") ? read<Lease[]>(`/leases?buildingId=${buildingId}`) : [],
  ]);
  const leaseOf = (unit: Unit, state: Lease["state"]) =>
    leases.find((lease) => lease.unit.id === unit.id && lease.state === state);

  const sold = units.filter((unit) => unit.ownerAccount).length;
  const leased = units.filter((unit) => !unit.ownerAccount && leaseOf(unit, "in_force")).length;
  const rows = [
    ...building.floors.toReversed().map((floor) => ({
      id: floor.id,
      name: floor.name,
      units: units.filter((unit) => unit.floorId === floor.id),
    })),
    { id: "none", name: t("floors.none"), units: units.filter((unit) => !unit.floorId) },
  ].filter((row) => row.id !== "none" || row.units.length > 0);

  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <p>
          <Link className={styles.quiet} href={`/admin/organizations/${organizationId}/buildings`}>
            {t("buildings.title")}
          </Link>
        </p>
        <h1>{building.name}</h1>
        {units.length > 0 && can("leases.view") && (
          <p className={styles.soft}>
            {t("units.summary", {
              leased: String(leased),
              vacant: String(units.length - sold - leased),
              sold: String(sold),
            })}
          </p>
        )}
        {can("expenses.view") && (
          <p>
            <Link
              className={styles.quiet}
              href={`/admin/organizations/${organizationId}/expenses?buildingId=${buildingId}`}
            >
              {t("expenses.title")}
            </Link>
          </p>
        )}
        {can("catalog.view") && (
          <p>
            <Link
              className={styles.quiet}
              href={`/admin/organizations/${organizationId}/areas?buildingId=${buildingId}`}
            >
              {t("areas.title")}
            </Link>
          </p>
        )}
      </div>

      {units.length === 0 && <p>{t("units.empty")}</p>}
      {rows.length > 0 && (
        <div className={styles.facade}>
          {rows.map((row) => (
            <section key={row.id} className={styles.floor}>
              <h2>{row.name}</h2>
              <ul className={styles.windows}>
                {row.units.map((unit) => (
                  <li key={unit.id}>
                    <UnitWindow
                      unit={unit}
                      current={leaseOf(unit, "in_force")}
                      next={leaseOf(unit, "upcoming")}
                      known={can("leases.view")}
                      locale={locale}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className={styles.actions}>
        {can("units.manage") && (
          <Disclosure label={t("units.add")}>
            <ApiForm
              method="POST"
              action={`/organizations/${organizationId}/units`}
              submit={t("units.add")}
              messages={formMessages(t, "units.conflict")}
            >
              <input type="hidden" name="buildingId" value={buildingId} />
              <div className={styles.fields}>
                <UnitFields t={t} floors={building.floors} />
              </div>
            </ApiForm>
          </Disclosure>
        )}
        {can("buildings.manage") && (
          <Disclosure label={t("floors.add")}>
            <ApiForm
              method="POST"
              action={`/organizations/${organizationId}/buildings/${buildingId}/floors`}
              submit={t("floors.add")}
              messages={formMessages(t, "floors.conflict")}
            >
              <div className={styles.fields}>
                <Field label={t("common.name")} name="name" required maxLength={60} />
                <Field
                  label={t("floors.level")}
                  name="level"
                  type="number"
                  as="number"
                  min={-20}
                  max={200}
                  required
                />
              </div>
            </ApiForm>
          </Disclosure>
        )}
      </div>

      <div className={styles.columns} id="hours">
        <OpeningHours
          locale={locale}
          action={`/organizations/${organizationId}/buildings/${buildingId}/opening-hours`}
          hours={building.openingHours}
          canManage={can("buildings.manage")}
        />
        <Closures
          t={t}
          locale={locale}
          action={`/organizations/${organizationId}/buildings/${buildingId}/closures`}
          building={building}
          canManage={can("buildings.manage")}
        />
      </div>
    </div>
  );
}

function UnitWindow(props: {
  unit: Unit;
  current?: Lease;
  next?: Lease;
  /** Whether the visitor may know if it is leased. */
  known: boolean;
  locale: Locale;
}) {
  const { unit, current, next, locale } = props;
  const t = translator(locale);
  const state = unit.ownerAccount
    ? t("units.state.sold")
    : !props.known
      ? undefined
      : current
        ? t("units.state.leased")
        : next
          ? t("units.state.upcoming", { day: formatDay(locale, next.startsOn) })
          : t("units.state.vacant");
  return (
    <Link
      className={styles.unit}
      href={`/admin/organizations/${unit.organizationId}/units/${unit.id}`}
    >
      <Window state={unit.ownerAccount ? "shut" : current ? "lit" : "dark"} />
      <span>
        <strong>{unit.name}</strong>
        <br />
        {unit.kind !== "home" && (
          <>
            {t(`units.kind.${unit.kind}`)}
            <br />
          </>
        )}
        {state}
      </span>
    </Link>
  );
}

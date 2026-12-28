import { load, localeOf, session, translator } from "@tower/zone";
import { ApiForm, formMessages, type Lease, styles, type Unit } from "@tower/zone/ui";
import { notFound } from "next/navigation";
import { type Meter, METER_KINDS, MeterPanel } from "../../../lib/meters.tsx";

type Props = { params: Promise<{ unitId: string }> };

/** The electricity and water of a Unit, for the person who follows them and nobody else. */
export default async function Meters({ params }: Props) {
  const { unitId } = await params;
  const here = `/meters/${unitId}`;
  const [all, units, leases] = await Promise.all([
    load<Meter[]>("/me/meters", here),
    load<(Unit & { building: { name: string } })[]>("/me/units", here),
    load<Lease[]>("/me/leases", here),
  ]);
  const meters = all.filter((meter) => meter.unit.id === unitId);
  const held =
    units.find((unit) => unit.id === unitId) ??
    leases.find(
      (lease) => lease.unit.id === unitId && lease.as === "lessee" && lease.state !== "ended",
    )?.unit;
  // Whoever left the Unit keeps what they recorded, and can delete it.
  const unit = held ?? meters[0]?.unit;
  if (!unit) notFound();
  const locale = await localeOf(await session());
  const t = translator(locale);
  const missing = METER_KINDS.filter((kind) => !meters.some((meter) => meter.kind === kind));
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <h1>{t("meter.title")}</h1>
        <p>
          {unit.name}, {unit.building.name}
        </p>
        <p className={styles.soft}>{t("meter.private")}</p>
      </div>
      {meters.map((meter) => (
        <MeterPanel key={meter.id} t={t} locale={locale} meter={meter} />
      ))}
      {held && missing.length > 0 && (
        <section className={styles.panel}>
          <p>{t("meter.invite")}</p>
          <div className={styles.actions}>
            {missing.map((kind) => (
              <ApiForm
                key={kind}
                method="POST"
                action="/me/meters"
                body={{ unitId, kind }}
                submit={t(`meter.add.${kind}`)}
                messages={formMessages(t, "meter.add.conflict")}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

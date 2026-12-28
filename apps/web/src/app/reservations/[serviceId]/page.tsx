import { load, localeOf, session, translator } from "@tower/zone";
import { styles } from "@tower/zone/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DayPicker } from "../../../lib/day-picker.tsx";
import {
  type Availability,
  type ReservableService,
  rulesText,
} from "../../../lib/reservations.tsx";
import own from "../../../lib/reservations.module.css";
import { ReserveForm } from "../../../lib/reserve-form.tsx";

type Props = {
  params: Promise<{ serviceId: string }>;
  searchParams: Promise<{ day?: string | string[] }>;
};

const isFree = ({ resources }: Availability) =>
  resources.some(({ starts }) => starts.some(({ ends }) => ends.length > 0));

const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Reserving one Service: a day, a free time of it and how long. */
export default async function Reserve({ params, searchParams }: Props) {
  const { serviceId } = await params;
  const { day } = await searchParams;
  const here = `/reservations/${serviceId}`;
  const services = await load<ReservableService[]>("/me/reservable-services", here);
  const service = services.find(({ id }) => id === serviceId);
  if (!service) notFound();
  const { timeZone } = service.building;
  const on = (wanted: string) =>
    load<Availability>(
      `/organizations/${service.organizationId}/services/${serviceId}/availability?day=${encodeURIComponent(wanted)}`,
      here,
    );
  const asked = typeof day === "string" ? day : undefined;
  let shown = await on(asked ?? new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date()));
  // In the evening, or with a notice of a day, today has nothing: show the first day that may.
  for (let tries = 0; !asked && !isFree(shown) && tries < 3; tries++) {
    const next = nextDay(shown.day);
    if (next > shown.lastDay) break;
    shown = await on(next);
  }

  const locale = await localeOf(await session());
  const t = translator(locale);
  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <p>
          <Link className={styles.quiet} href="/reservations">
            {t("reservations.title")}
          </Link>
        </p>
        <h1>{service.name}</h1>
        <p>{service.building.name}</p>
        {service.description && <p>{service.description}</p>}
        <ul className={own.rules}>
          {rulesText(t, locale, service).map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </div>
      <section className={styles.panel} aria-label={t("reserve.submit")}>
        <DayPicker
          locale={locale}
          path={here}
          day={shown.day}
          first={shown.firstDay}
          last={shown.lastDay}
        />
        {!shown.open ? (
          <p>{t("reserve.closed")}</p>
        ) : (
          <ReserveForm
            key={shown.day}
            locale={locale}
            service={service}
            resources={shown.resources}
          />
        )}
      </section>
    </div>
  );
}

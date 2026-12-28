import { load, localeOf, session, translator } from "@tower/zone";
import { Disclosure, formatWhen, styles } from "@tower/zone/ui";
import Link from "next/link";
import {
  isAhead,
  type ReservableService,
  type Reservation,
  ReservationItem,
  rulesText,
} from "../../lib/reservations.tsx";

type Props = { searchParams: Promise<{ done?: string | string[] }> };

export default async function Reservations({ searchParams }: Props) {
  const { done } = await searchParams;
  const [reservations, services] = await Promise.all([
    load<Reservation[]>("/me/reservations", "/reservations"),
    load<ReservableService[]>("/me/reservable-services", "/reservations"),
  ]);
  const locale = await localeOf(await session());
  const t = translator(locale);
  const ahead = reservations.filter((reservation) => isAhead(reservation));
  const before = reservations.filter((reservation) => !isAhead(reservation)).toReversed();
  const made = ahead.find(({ id }) => id === done);
  // The same area may be in two buildings of the same person.
  const several = new Set(services.map(({ building }) => building.id)).size > 1;
  return (
    <div className={styles.stack}>
      <h1>{t("reservations.title")}</h1>
      {made && (
        <p role="status" className={styles.done}>
          {t("reservations.done", {
            service: made.service.name,
            when: formatWhen(t, locale, made.service.building.timeZone, made.startsAt, made.endsAt),
          })}
        </p>
      )}
      <div className={styles.columns}>
        <section className={styles.panel}>
          <h2>{t("reserve.title")}</h2>
          {services.length === 0 ? (
            <p>{t("reserve.none")}</p>
          ) : (
            <ul className={styles.list}>
              {services.map((service) => (
                <li key={service.id}>
                  <Link className={styles.row} href={`/reservations/${service.id}`}>
                    <span>
                      <strong>{service.name}</strong>
                      {several && `, ${service.building.name}`}
                      <br />
                      <span className={styles.soft}>
                        {rulesText(t, locale, service).join(". ")}.
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={styles.panel}>
          <h2>{t("reservations.upcoming")}</h2>
          {ahead.length === 0 ? (
            <p>{t("reservations.none")}</p>
          ) : (
            <ul className={styles.list}>
              {ahead.map((reservation) => (
                <ReservationItem
                  key={reservation.id}
                  t={t}
                  locale={locale}
                  reservation={reservation}
                />
              ))}
            </ul>
          )}
          {before.length > 0 && (
            <Disclosure label={t("reservations.past")}>
              <ul className={styles.list}>
                {before.map((reservation) => (
                  <ReservationItem
                    key={reservation.id}
                    t={t}
                    locale={locale}
                    reservation={reservation}
                  />
                ))}
              </ul>
            </Disclosure>
          )}
        </section>
      </div>
    </div>
  );
}

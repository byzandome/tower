import { load, localeOf, session, translator } from "@tower/zone";
import { formatEuros, formatWhen, type Lease, styles, type Unit, Window } from "@tower/zone/ui";
import Link from "next/link";
import type { Meter } from "../lib/meters.tsx";
import { isAhead, type ReservableService, type Reservation } from "../lib/reservations.tsx";
import { Welcome } from "./welcome.tsx";

type Props = { searchParams: Promise<{ sign_in?: string }> };

export default async function Home({ searchParams }: Props) {
  const current = await session();
  const locale = await localeOf(current);
  const t = translator(locale);
  if (current.state === "unavailable") return <p>{t("session.unavailable")}</p>;
  if (current.state === "signed-out")
    return <Welcome t={t} failed={(await searchParams).sign_in === "failed"} />;
  if (current.state === "no-person") return <p>{t("session.no_person")}</p>;

  const [leases, units, meters, reservations, services] = await Promise.all([
    load<Lease[]>("/me/leases", "/"),
    load<(Unit & { building: { name: string } })[]>("/me/units", "/"),
    load<Meter[]>("/me/meters", "/"),
    load<Reservation[]>("/me/reservations", "/"),
    load<ReservableService[]>("/me/reservable-services", "/"),
  ]);
  const booked = reservations.filter((reservation) => isAhead(reservation));
  const rented = leases.filter((lease) => lease.as === "lessee" && lease.state !== "ended");
  const held = new Set([...rented.map(({ unit }) => unit.id), ...units.map(({ id }) => id)]);
  const left = new Map(
    meters.filter(({ unit }) => !held.has(unit.id)).map(({ unit }) => [unit.id, unit]),
  );
  const leasedOut = (unit: Unit) =>
    leases.find(
      (lease) => lease.unit.id === unit.id && lease.state === "in_force" && lease.landlord !== null,
    );
  return (
    <div className={styles.stack}>
      <h1>{t("home.greeting.signed_in", { name: current.person.name })}</h1>
      <div className={styles.columns}>
        {rented.length > 0 && (
          <section className={styles.panel}>
            <h2>{t("home.leases")}</h2>
            <ul className={styles.list}>
              {rented.map((lease) => (
                <li key={lease.id}>
                  <Link className={styles.home} href={`/leases/${lease.id}`}>
                    <Window state={lease.state === "in_force" ? "lit" : "dark"} />
                    <span>
                      <strong>{lease.unit.name}</strong>
                      {lease.unit.building.name}
                      <br />
                      {t("lease.per_month", { amount: formatEuros(locale, lease.rentCents) })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {units.length > 0 && (
          <section className={styles.panel}>
            <h2>{t("home.units")}</h2>
            <ul className={styles.list}>
              {units.map((unit) => {
                const lease = leasedOut(unit);
                return (
                  <li key={unit.id}>
                    <Link className={styles.home} href={`/units/${unit.id}`}>
                      <Window state={lease ? "lit" : "dark"} />
                      <span>
                        <strong>{unit.name}</strong>
                        {unit.building.name}
                        <br />
                        {lease
                          ? `${t("units.state.leased")}, ${t("lease.per_month", { amount: formatEuros(locale, lease.rentCents) })}`
                          : t("lease.none")}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {(services.length > 0 || booked.length > 0) && (
          <section className={styles.panel}>
            <h2>{t("reservations.title")}</h2>
            {booked.length === 0 ? (
              <p>{t("reservations.none")}</p>
            ) : (
              <ul className={styles.list}>
                {booked.slice(0, 3).map(({ id, service, startsAt, endsAt }) => (
                  <li key={id} className={styles.row}>
                    <span>
                      <strong>{service.name}</strong>
                      <br />
                      {formatWhen(t, locale, service.building.timeZone, startsAt, endsAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/reservations">{t("home.reservations.open")}</Link>
          </section>
        )}
        {left.size > 0 && (
          <section className={styles.panel}>
            <h2>{t("meter.home")}</h2>
            <p className={styles.soft}>{t("meter.home.left")}</p>
            <ul className={styles.list}>
              {[...left.values()].map((unit) => (
                <li key={unit.id}>
                  <Link className={styles.row} href={`/meters/${unit.id}`}>
                    <span>
                      <strong>{unit.name}</strong>
                      <br />
                      {unit.building.name}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <p className={styles.soft}>
        <a href="/api/me/data" download>
          {t("home.my_data")}
        </a>
        <br />
        {t("home.my_data.explain")}
      </p>
    </div>
  );
}

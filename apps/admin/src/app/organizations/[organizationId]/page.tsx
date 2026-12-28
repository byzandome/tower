import { formatEuros } from "@tower/zone/ui";
import Link from "next/link";
import styles from "../../../lib/admin.module.css";
import { withQuery } from "../../../lib/query.ts";
import { PageHead } from "../../../lib/table.tsx";
import { type BuildingRow, workplace } from "../../../lib/workplace.ts";

type Props = { params: Promise<{ organizationId: string }> };

interface Summary {
  endingSoonDays: number;
  units: { leased: number; vacant: number; sold: number } | null;
  leases: { endingSoon: number; notJoined: number; rentCents: number } | null;
  expenses: {
    unpaid: number;
    unpaidCents: number;
    byMonth: { month: string; amountCents: number }[];
  } | null;
}

export default async function Overview({ params }: Props) {
  const { organizationId } = await params;
  const { can, read, locale, t } = await workplace(organizationId);
  if (!can("units.view"))
    return (
      <div className={styles.page}>
        <PageHead title={t("nav.summary")} />
        <p>{t("summary.nothing")}</p>
      </div>
    );
  const [{ units, leases, expenses, endingSoonDays }, buildings] = await Promise.all([
    read<Summary>("/portfolio/summary"),
    read<BuildingRow[]>("/portfolio/buildings"),
  ]);
  const home = `/organizations/${organizationId}`;
  const days = String(endingSoonDays);
  const attention = [
    leases && {
      count: leases.endingSoon,
      label: t("summary.ending", { days }),
      href: `${home}/leases?endsWithinDays=${days}&sort=endsOn`,
    },
    leases && {
      count: leases.notJoined,
      label: t("summary.not_joined"),
      href: `${home}/leases?joined=false`,
    },
    expenses && {
      count: expenses.unpaid,
      label: t("summary.unpaid", { amount: formatEuros(locale, expenses.unpaidCents) }),
      href: `${home}/expenses?paid=false&sort=issuedOn`,
    },
    units && {
      count: units.vacant,
      label: t("summary.vacant"),
      href: `${home}/units?state=vacant`,
    },
  ].filter((item) => item !== null);
  return (
    <div className={styles.page}>
      <PageHead title={t("nav.summary")} />
      {attention.length > 0 && (
        <section className={styles.block} aria-labelledby="attention">
          <h2 id="attention">{t("summary.attention")}</h2>
          <ul className={styles.attention}>
            {attention.map((item) => (
              <li key={item.href} data-none={item.count === 0 || undefined}>
                <Link href={item.href}>
                  <strong>{item.count}</strong>
                  <span>{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={styles.blocks}>
        {units && leases && (
          <section className={styles.block} aria-labelledby="occupancy">
            <h2 id="occupancy">{t("summary.occupancy")}</h2>
            <p>
              {t("summary.occupancy.value", {
                leased: String(units.leased),
                available: String(units.leased + units.vacant),
              })}
              <br />
              {t("summary.rent")}:{" "}
              {t("summary.rent.value", { amount: formatEuros(locale, leases.rentCents) })}
            </p>
            <ul className={styles.legend}>
              {(["leased", "vacant", "sold"] as const).map((state) => (
                <li key={state}>
                  <span aria-hidden="true" className={`${styles.pane} ${styles[LIGHTS[state]]}`} />
                  {t(`buildings.${state}`)}
                </li>
              ))}
            </ul>
            <ul className={styles.occupancy}>
              {buildings
                .filter((building) => building.units > 0)
                .map((building) => (
                  <li key={building.id}>
                    <Link href={`${home}/buildings/${building.id}`}>{building.name}</Link>
                    <span className={styles.bar}>
                      {(["leased", "vacant", "sold"] as const)
                        .filter((state) => building[state] > 0)
                        .map((state) => (
                          <Link
                            key={state}
                            className={styles[LIGHTS[state]]}
                            style={{ flexGrow: building[state] }}
                            href={withQuery(
                              `${home}/units`,
                              {},
                              { buildingId: building.id, state },
                            )}
                            data-tip={`${t(`buildings.${state}`)}: ${building[state]}`}
                            aria-label={`${building.name}, ${t(`buildings.${state}`)}: ${building[state]}`}
                          />
                        ))}
                    </span>
                    <span className={styles.share}>
                      {`${building.leased}/${building.leased + building.vacant}`}
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        )}
        {expenses && (
          <section className={styles.block} aria-labelledby="by-month">
            <h2 id="by-month">{t("summary.by_month")}</h2>
            <Months months={expenses.byMonth} locale={locale} path={`${home}/expenses`} />
          </section>
        )}
      </div>
    </div>
  );
}

const LIGHTS = { leased: "lit", vacant: "dark", sold: "shut" } as const;

/** One bar per month. Each opens its Expenses, which are the same numbers as a table. */
function Months(props: {
  months: { month: string; amountCents: number }[];
  locale: Parameters<typeof formatEuros>[0];
  path: string;
}) {
  const { months, locale } = props;
  const top = Math.max(...months.map(({ amountCents }) => amountCents));
  const name = (month: string, style: "short" | "long") =>
    new Intl.DateTimeFormat(locale, {
      month: style,
      year: style === "long" ? "numeric" : undefined,
      timeZone: "UTC",
    }).format(new Date(`${month}-01T00:00:00Z`));
  return (
    <ol className={styles.months}>
      {months.map(({ month, amountCents }) => {
        const [year, number] = month.split("-").map(Number) as [number, number];
        const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
        const label = `${name(month, "long")}: ${formatEuros(locale, amountCents)}`;
        return (
          <li key={month}>
            <Link
              href={withQuery(props.path, {}, { from: `${month}-01`, to: last })}
              aria-label={label}
              data-tip={label}
            >
              {/* Only the highest is written: the rest are read against it. */}
              {amountCents === top && top > 0 && <small>{formatEuros(locale, amountCents)}</small>}
              <span style={{ height: `${top > 0 ? (amountCents / top) * 100 : 0}%` }} />
            </Link>
            <span aria-hidden="true">{name(month, "short")}</span>
          </li>
        );
      })}
    </ol>
  );
}

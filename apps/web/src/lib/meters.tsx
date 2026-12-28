import type { Locale } from "@tower/zone";
import {
  ApiForm,
  Disclosure,
  Facts,
  Field,
  formatDay,
  formatEuros,
  formMessages,
  styles,
  type T,
} from "@tower/zone/ui";
import Link from "next/link";
import { HoursForm } from "./hours-form.tsx";
import own from "./meters.module.css";

export const METER_KINDS = ["electricity", "water"] as const;
type MeterKind = (typeof METER_KINDS)[number];

interface Tariff {
  unitPrice: number;
  flatPrice?: number;
  valleyPrice?: number;
  powerKw?: number;
  powerPrice?: number;
  powerValleyPrice?: number;
  fixedMonthlyCents?: number;
  vatPercent: number;
}

/** Amounts are Wh or litres; months are `YYYY-MM`. */
export interface Meter {
  id: string;
  kind: MeterKind;
  unit: { id: string; name: string; building: { id: string; name: string } };
  tariff: Tariff | null;
  readings: { day: string; amount: number }[];
  hoursUntil: string | null;
  months: { month: string; amount: number; days: number }[];
  estimate: {
    month: string;
    basis: "last_year" | "recent";
    sampleDays: number;
    amount: number;
    periods: { peak: number; flat: number; valley: number } | null;
    cost: {
      energyCents: number;
      powerCents: number;
      fixedCents: number;
      electricityTaxCents: number;
      vatCents: number;
      totalCents: number;
    } | null;
    needsHours: boolean;
  } | null;
}

interface Texts {
  t: T;
  locale: Locale;
}

const UNITS = { electricity: "kWh", water: "m³" } as const;

function formatAmount(locale: Locale, kind: MeterKind, amount: number, digits?: number) {
  const value = amount / 1_000;
  const maximumFractionDigits = digits ?? (value < 100 ? 1 : 0);
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value)} ${UNITS[kind]}`;
}

const formatMonth = (locale: Locale, month: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();

/** What next month looks like, in one sentence. */
function estimateText({ t, locale }: Texts, { kind, estimate }: Meter) {
  if (!estimate) return t("meter.estimate.none");
  const values = {
    month: formatMonth(locale, estimate.month, { month: "long" }),
    amount: formatAmount(locale, kind, estimate.amount),
  };
  return estimate.cost
    ? t("meter.estimate", {
        ...values,
        // Whole euros: the cents would promise a precision it does not have.
        cost: new Intl.NumberFormat(locale, {
          style: "currency",
          currency: "EUR",
          maximumFractionDigits: 0,
        }).format(estimate.cost.totalCents / 100),
      })
    : t("meter.estimate.amount", values);
}

function Estimate({ t, locale, meter }: Texts & { meter: Meter }) {
  const { kind, estimate, tariff } = meter;
  const cost = estimate?.cost;
  const parts: [string, number][] = cost
    ? [
        [t(kind === "water" ? "meter.cost.water" : "meter.cost.energy"), cost.energyCents],
        [t("meter.cost.power"), cost.powerCents],
        [t("meter.cost.fixed"), cost.fixedCents],
        [t("meter.cost.tax"), cost.electricityTaxCents],
        [t("meter.cost.vat"), cost.vatCents],
      ]
    : [];
  return (
    <>
      <p className={own.estimate}>{estimateText({ t, locale }, meter)}</p>
      {estimate && (
        <p className={styles.soft}>
          {estimate.basis === "recent"
            ? t("meter.estimate.recent", { days: String(estimate.sampleDays) })
            : t("meter.estimate.last_year", {
                month: formatMonth(
                  locale,
                  `${Number(estimate.month.slice(0, 4)) - 1}${estimate.month.slice(4)}`,
                  {
                    month: "long",
                    year: "numeric",
                  },
                ),
                days: String(estimate.sampleDays),
              })}{" "}
          {!tariff && t("meter.estimate.no_tariff")}
          {estimate.needsHours && t("meter.estimate.needs_hours")}
        </p>
      )}
      {cost && (
        <Facts
          items={parts
            .filter(([, cents]) => cents > 0)
            .map(([label, cents]) => [label, formatEuros(locale, cents)])}
        />
      )}
      {estimate?.periods && (
        <p className={styles.soft}>
          {t("meter.periods", {
            peak: formatAmount(locale, kind, estimate.periods.peak),
            flat: formatAmount(locale, kind, estimate.periods.flat),
            valley: formatAmount(locale, kind, estimate.periods.valley),
          })}
        </p>
      )}
    </>
  );
}

function Months({ t, locale, meter }: Texts & { meter: Meter }) {
  const most = Math.max(...meter.months.map(({ amount }) => amount), 1);
  return (
    <div className={styles.group}>
      <h3>{t("meter.months")}</h3>
      <ul className={own.months}>
        {meter.months.toReversed().map(({ month, amount, days }) => {
          const partial = days < daysIn(month);
          return (
            <li key={month}>
              <span>{formatMonth(locale, month, { month: "short", year: "numeric" })}</span>
              <span
                aria-hidden="true"
                className={partial ? `${own.bar} ${own.partial}` : own.bar}
                style={{ width: `${(amount / most) * 100}%` }}
              />
              <span className={own.value}>
                {formatAmount(locale, meter.kind, amount)}
                {partial && (
                  <span className={styles.soft}>
                    {" "}
                    ({t("meter.months.partial", { days: String(days) })})
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TariffForm({ t, meter }: { t: T; meter: Meter }) {
  const { kind, tariff } = meter;
  const optional = (label: string) => `${label} (${t("common.optional")})`;
  const number = { type: "number", min: 0, step: "any", inputMode: "decimal" } as const;
  const price = (name: keyof Tariff, label: string, unit: string) => (
    <Field
      {...number}
      as="number"
      label={optional(`${label}, ${unit}`)}
      name={name}
      defaultValue={tariff?.[name]}
    />
  );
  return (
    <ApiForm
      key={JSON.stringify(tariff)}
      method="PUT"
      action={`/me/meters/${meter.id}/tariff`}
      submit={t("common.save")}
      messages={formMessages(t)}
    >
      <p className={styles.soft}>{t("meter.tariff.explain")}</p>
      <div className={styles.fields}>
        <Field
          {...number}
          as="number"
          label={`${t(`meter.tariff.unit_price.${kind}`)}, €/${UNITS[kind]}`}
          hint={t(`meter.tariff.unit_price.${kind}.hint`)}
          name="unitPrice"
          required
          defaultValue={tariff?.unitPrice}
        />
        {kind === "electricity" && (
          <>
            {price("flatPrice", t("meter.tariff.flat"), "€/kWh")}
            {price("valleyPrice", t("meter.tariff.valley"), "€/kWh")}
            {price("powerKw", t("meter.tariff.power"), "kW")}
            {price("powerPrice", t("meter.tariff.power_price"), t("meter.tariff.per_kw_day"))}
            {price(
              "powerValleyPrice",
              t("meter.tariff.power_valley_price"),
              t("meter.tariff.per_kw_day"),
            )}
          </>
        )}
        <Field
          {...number}
          as="euros"
          step="0.01"
          label={optional(`${t("meter.tariff.fixed")}, €`)}
          hint={t("meter.tariff.fixed.hint")}
          name="fixedMonthlyCents"
          defaultValue={
            tariff?.fixedMonthlyCents === undefined ? undefined : tariff.fixedMonthlyCents / 100
          }
        />
        <Field
          {...number}
          as="number"
          max={100}
          label={`${t("meter.tariff.vat")}, %`}
          name="vatPercent"
          required
          defaultValue={tariff?.vatPercent ?? (kind === "electricity" ? 21 : 10)}
        />
      </div>
    </ApiForm>
  );
}

function Readings({ t, locale, meter }: Texts & { meter: Meter }) {
  return (
    <Disclosure label={t("meter.readings")}>
      <ul className={styles.list}>
        {meter.readings.map(({ day, amount }) => (
          <li key={day} className={styles.row}>
            <span>
              {formatDay(locale, day)}
              <br />
              <strong>{formatAmount(locale, meter.kind, amount, 3)}</strong>
            </span>
            <ApiForm
              method="DELETE"
              action={`/me/meters/${meter.id}/readings/${day}`}
              submit={t("meter.reading.delete")}
              messages={formMessages(t)}
            />
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

/** All about one Meter, and what its person can do with it. */
export function MeterPanel({ t, locale, meter }: Texts & { meter: Meter }) {
  const { id, kind, readings, months, tariff, hoursUntil } = meter;
  const action = `/me/meters/${id}`;
  return (
    <section className={styles.panel}>
      <h2>{t(`meter.kind.${kind}`)}</h2>
      <Estimate t={t} locale={locale} meter={meter} />
      {months.length > 0 && <Months t={t} locale={locale} meter={meter} />}
      {hoursUntil && (
        <p className={styles.soft}>
          {t("meter.hours.until", { day: formatDay(locale, hoursUntil) })}
        </p>
      )}
      <div className={styles.actions}>
        {kind === "electricity" && (
          <Disclosure label={t("meter.hours")}>
            <HoursForm locale={locale} meterId={id} />
          </Disclosure>
        )}
        <Disclosure label={t("meter.reading.add")}>
          <ApiForm
            method="POST"
            action={`${action}/readings`}
            submit={t("meter.reading.add")}
            messages={formMessages(t, "meter.reading.conflict")}
          >
            <p className={styles.soft}>{t("meter.reading.explain")}</p>
            <div className={styles.fields}>
              <Field label={t("meter.reading.day")} name="day" type="date" required />
              <Field
                as="thousandths"
                label={`${t("meter.reading.amount")}, ${UNITS[kind]}`}
                name="amount"
                type="number"
                min={0}
                step="0.001"
                inputMode="decimal"
                required
              />
            </div>
          </ApiForm>
        </Disclosure>
        {readings.length > 0 && <Readings t={t} locale={locale} meter={meter} />}
        <Disclosure label={t(tariff ? "meter.tariff.edit" : "meter.tariff.add")}>
          <TariffForm t={t} meter={meter} />
        </Disclosure>
        <Disclosure label={t("meter.delete")}>
          <ApiForm
            method="DELETE"
            action={action}
            submit={t("meter.delete.submit")}
            messages={formMessages(t)}
          >
            <p className={styles.soft}>{t("meter.delete.explain")}</p>
          </ApiForm>
        </Disclosure>
        {(readings.length > 0 || hoursUntil) && (
          <a href={`/api${action}/data.csv`} download>
            {t("meter.data")}
          </a>
        )}
      </div>
    </section>
  );
}

/** What a Unit's page says of its Meters, with the way to all the rest. */
export function MetersSummary(
  props: Texts & {
    unitId: string;
    meters: Meter[];
    /** Whether the person holds the Unit now, and so can add Meters. */
    holds: boolean;
  },
) {
  const { t, unitId, holds } = props;
  const meters = props.meters.filter(({ unit }) => unit.id === unitId);
  if (meters.length === 0 && !holds) return null;
  return (
    <section className={styles.panel}>
      <h2>{t("meter.title")}</h2>
      {meters.length === 0 ? (
        <p>{t("meter.invite")}</p>
      ) : (
        <dl className={styles.facts}>
          {meters.map((meter) => (
            <div key={meter.id}>
              <dt>{t(`meter.kind.${meter.kind}`)}</dt>
              <dd>{estimateText(props, meter)}</dd>
            </div>
          ))}
        </dl>
      )}
      <Link href={`/meters/${unitId}`}>{t("meter.open")}</Link>
    </section>
  );
}

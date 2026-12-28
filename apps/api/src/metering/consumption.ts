import type { MeterKind } from "../db/enums.ts";
import { addDays, addMonths, daysBetween, daysInMonth, monthOf, weekday } from "./calendar.ts";

/** What the contract of a supply costs, without taxes, as its bills and offers say it. */
export interface Tariff {
  /** Euros per kWh or m³. With three prices, the one of the peak hours. */
  unitPrice: number;
  /** Electricity priced by time of day has these two as well. */
  flatPrice?: number | null;
  valleyPrice?: number | null;
  /** Contracted power, and euros per kW and day in each of its two periods. */
  powerKw?: number | null;
  powerPrice?: number | null;
  powerValleyPrice?: number | null;
  /** Meter rental, water service fee and the like. */
  fixedMonthlyCents?: number | null;
  vatPercent: number;
}

/** Special electricity tax, on energy and power, before VAT. Checked in December 2026. */
const ELECTRICITY_TAX = 0.0511269632;

/** Days of data an average needs to say anything. */
const ENOUGH_DAYS = 7;
const RECENT_DAYS = 60;
const MOST_OF_A_MONTH = 0.9;

/** National holidays of fixed date, which count as a weekend (CNMC Circular 3/2020). */
const HOLIDAYS = ["01-01", "01-06", "05-01", "08-15", "10-12", "11-01", "12-06", "12-08", "12-25"];

/** The hours of each period on a working day, by the hour they start. */
const PEAK = [10, 11, 12, 13, 18, 19, 20, 21];
const VALLEY = [0, 1, 2, 3, 4, 5, 6, 7];

/** Wh in the peak, flat and valley hours of the 2.0TD tariff. */
export type Periods = [peak: number, flat: number, valley: number];

export function periodsOf(day: string, hours: readonly number[], timeZone: string): Periods {
  const periods: Periods = [0, 0, 0];
  const restful = [0, 6].includes(weekday(day)) || HOLIDAYS.includes(day.slice(5));
  // Ceuta and Melilla have their peak hours one hour later.
  const shift = timeZone === "Africa/Ceuta" ? 1 : 0;
  for (const [hour, wh] of hours.entries()) {
    const period = restful || VALLEY.includes(hour) ? 2 : PEAK.includes(hour - shift) ? 0 : 1;
    periods[period] += wh;
  }
  return periods;
}

export interface DayUse {
  /** Wh or litres. */
  amount: number;
  /** Only when the hours are known. */
  hours?: readonly number[];
}

const sum = (amounts: readonly number[]) => amounts.reduce((total, amount) => total + amount, 0);

/**
 * What was used each day. Hours are exact; between two readings, what is left is spread evenly
 * over the days without them. A reading counts from the start of its day.
 */
export function dailyUse(
  hourly: { day: string; amounts: readonly number[] }[],
  readings: { day: string; amount: number }[],
) {
  const use = new Map<string, DayUse>(
    hourly.map(({ day, amounts }) => [day, { amount: sum(amounts), hours: amounts }]),
  );
  const ordered = readings.toSorted((a, b) => a.day.localeCompare(b.day));
  for (const [i, to] of ordered.entries()) {
    const from = ordered[i - 1];
    if (!from) continue;
    const days = Array.from({ length: daysBetween(from.day, to.day) }, (_, n) =>
      addDays(from.day, n),
    );
    const unknown = days.filter((day) => !use.has(day));
    const known = sum(days.map((day) => use.get(day)?.amount ?? 0));
    const each = Math.max(0, to.amount - from.amount - known) / unknown.length;
    for (const day of unknown) use.set(day, { amount: each });
  }
  return use;
}

/** The months with data, up to this one and at most 13, so a year ago can be compared. */
export function monthlyUse(use: Map<string, DayUse>, today: string) {
  const months = new Map<string, { month: string; amount: number; days: number }>();
  const first = addMonths(monthOf(today), -12);
  for (const [day, { amount }] of use) {
    const month = monthOf(day);
    if (month < first) continue;
    const total = months.get(month) ?? { month, amount: 0, days: 0 };
    months.set(month, { month, amount: total.amount + amount, days: total.days + 1 });
  }
  return [...months.values()]
    .map((total) => ({ ...total, amount: Math.round(total.amount) }))
    .toSorted((a, b) => a.month.localeCompare(b.month));
}

export interface Cost {
  energyCents: number;
  powerCents: number;
  fixedCents: number;
  electricityTaxCents: number;
  vatCents: number;
  totalCents: number;
}

export function costOf(
  kind: MeterKind,
  tariff: Tariff,
  use: { amount: number; periods: Periods | null; days: number },
): Cost | null {
  const { unitPrice, flatPrice, valleyPrice } = tariff;
  const byPeriod = flatPrice != null && valleyPrice != null;
  if (byPeriod && !use.periods) return null;
  const cents = (euros: number) => Math.round(euros * 100);
  const energyCents = byPeriod
    ? cents(
        (use.periods![0] * unitPrice +
          use.periods![1] * flatPrice +
          use.periods![2] * valleyPrice) /
          1_000,
      )
    : cents((use.amount * unitPrice) / 1_000);
  const powerCents = cents(
    (tariff.powerKw ?? 0) * ((tariff.powerPrice ?? 0) + (tariff.powerValleyPrice ?? 0)) * use.days,
  );
  const fixedCents = tariff.fixedMonthlyCents ?? 0;
  const electricityTaxCents =
    kind === "electricity" ? Math.round((energyCents + powerCents) * ELECTRICITY_TAX) : 0;
  const beforeVat = energyCents + powerCents + fixedCents + electricityTaxCents;
  const vatCents = Math.round((beforeVat * tariff.vatPercent) / 100);
  return {
    energyCents,
    powerCents,
    fixedCents,
    electricityTaxCents,
    vatCents,
    totalCents: beforeVat + vatCents,
  };
}

/**
 * What next month may use and cost: like the same month a year ago when most of it is known, and
 * otherwise like the last days. Nothing when there is too little to go by.
 */
export function estimateNextMonth(input: {
  kind: MeterKind;
  use: Map<string, DayUse>;
  tariff: Tariff | null;
  today: string;
  timeZone: string;
}) {
  const { kind, use, tariff, today, timeZone } = input;
  const month = addMonths(monthOf(today), 1);
  const lastYear = addMonths(month, -12);
  const within = (from: string, until: string) =>
    [...use].filter(([day]) => day >= from && day < until);
  const sameMonth = within(`${lastYear}-01`, `${addMonths(lastYear, 1)}-01`);
  const seasonal = sameMonth.length >= daysInMonth(lastYear) * MOST_OF_A_MONTH;
  const sample = seasonal ? sameMonth : within(addDays(today, -RECENT_DAYS), today);
  if (sample.length < ENOUGH_DAYS) return null;

  const days = daysInMonth(month);
  const amount = (sum(sample.map(([, { amount }]) => amount)) / sample.length) * days;
  const detailed = sample.flatMap(([day, { hours }]) =>
    hours ? [periodsOf(day, hours, timeZone)] : [],
  );
  let periods: Periods | null = null;
  if (kind === "electricity" && detailed.length >= ENOUGH_DAYS) {
    const totals = [0, 1, 2].map((i) => sum(detailed.map((period) => period[i]!)));
    // The days without hours are taken to be like the ones with them.
    const scale = amount / (sum(totals) || 1);
    periods = totals.map((wh) => Math.round(wh * scale)) as Periods;
  }
  const cost = tariff && costOf(kind, tariff, { amount, periods, days });
  return {
    month,
    basis: seasonal ? ("last_year" as const) : ("recent" as const),
    sampleDays: sample.length,
    amount: Math.round(amount),
    periods: periods && { peak: periods[0], flat: periods[1], valley: periods[2] },
    cost,
    /** Three prices need the hours, and readings do not have them. */
    needsHours: Boolean(tariff && !cost),
  };
}

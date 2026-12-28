import { describe, expect, it } from "vitest";
import { addDays } from "./calendar.ts";
import {
  costOf,
  dailyUse,
  estimateNextMonth,
  monthlyUse,
  periodsOf,
  type Tariff,
} from "./consumption.ts";

const flatDay = Array.from({ length: 24 }, () => 100);
const hoursFrom = (from: string, days: number, amounts = flatDay) =>
  Array.from({ length: days }, (_, i) => ({ day: addDays(from, i), amounts }));
const tariff: Tariff = { unitPrice: 0.2, vatPercent: 21 };
const MADRID = "Europe/Madrid";

describe("periods of the day", () => {
  it("has 8 hours of each on a working day", () => {
    expect(periodsOf("2026-12-15", flatDay, MADRID)).toEqual([800, 800, 800]);
  });

  it.each(["2026-12-12", "2026-12-13", "2026-12-08", "2027-01-06"])(
    "is all valley on %s",
    (day) => {
      expect(periodsOf(day, flatDay, MADRID)).toEqual([0, 0, 2_400]);
    },
  );

  it("starts the peak an hour later in Ceuta", () => {
    const at = (hour: number) => flatDay.map((wh, i) => (i === hour ? wh : 0));
    expect(periodsOf("2026-12-15", at(10), MADRID)).toEqual([100, 0, 0]);
    expect(periodsOf("2026-12-15", at(10), "Africa/Ceuta")).toEqual([0, 100, 0]);
    expect(periodsOf("2026-12-15", at(22), "Africa/Ceuta")).toEqual([100, 0, 0]);
  });
});

describe("daily use", () => {
  it("spreads what two readings add over the days between them", () => {
    const use = dailyUse(
      [],
      [
        { day: "2026-12-11", amount: 13_000 },
        { day: "2026-12-01", amount: 3_000 },
      ],
    );
    expect(use.size).toBe(10);
    expect(use.get("2026-12-01")).toEqual({ amount: 1_000 });
    expect(use.has("2026-12-11")).toBe(false);
  });

  it("keeps the hours it knows and spreads only the rest", () => {
    const use = dailyUse(hoursFrom("2026-12-01", 1), [
      { day: "2026-12-01", amount: 0 },
      { day: "2026-12-03", amount: 3_000 },
    ]);
    expect(use.get("2026-12-01")!.amount).toBe(2_400);
    expect(use.get("2026-12-02")!.amount).toBe(600);
  });

  it("adds up by month, a year back at most", () => {
    const use = dailyUse(hoursFrom("2025-11-01", 60), []);
    expect(monthlyUse(use, "2026-12-28")).toEqual([
      { month: "2025-12", amount: 30 * 2_400, days: 30 },
    ]);
  });
});

describe("the cost of a month", () => {
  it("adds power, fixed costs and taxes", () => {
    const full: Tariff = {
      ...tariff,
      powerKw: 4,
      powerPrice: 0.08,
      powerValleyPrice: 0.02,
      fixedMonthlyCents: 100,
    };
    expect(costOf("electricity", full, { amount: 200_000, periods: null, days: 30 })).toEqual({
      energyCents: 4_000,
      powerCents: 1_200,
      fixedCents: 100,
      electricityTaxCents: 266,
      vatCents: 1_169,
      totalCents: 6_735,
    });
  });

  it("has no electricity tax on water", () => {
    const water = { unitPrice: 2, vatPercent: 10 };
    expect(costOf("water", water, { amount: 10_000, periods: null, days: 30 })).toMatchObject({
      energyCents: 2_000,
      electricityTaxCents: 0,
      totalCents: 2_200,
    });
  });

  it("prices each period, and says nothing without them", () => {
    const three = { ...tariff, unitPrice: 0.3, flatPrice: 0.2, valleyPrice: 0.1 };
    const use = { amount: 60_000, days: 30 };
    const periods: [number, number, number] = [10_000, 20_000, 30_000];
    expect(costOf("electricity", three, { ...use, periods })!.energyCents).toBe(1_000);
    expect(costOf("electricity", three, { ...use, periods: null })).toBeNull();
  });
});

describe("the estimate of next month", () => {
  const today = "2026-12-28";
  const estimate = (use: ReturnType<typeof dailyUse>, plan: Tariff | null = tariff) =>
    estimateNextMonth({ kind: "electricity", use, tariff: plan, today, timeZone: MADRID });

  it("goes by the same month a year ago", () => {
    const use = dailyUse(
      [
        ...hoursFrom("2026-01-01", 30),
        ...hoursFrom(
          "2026-12-01",
          20,
          flatDay.map(() => 1),
        ),
      ],
      [],
    );
    expect(estimate(use)).toMatchObject({
      month: "2027-01",
      basis: "last_year",
      sampleDays: 30,
      amount: 31 * 2_400,
    });
  });

  it("goes by the last days when last year is not known", () => {
    const result = estimate(dailyUse(hoursFrom("2026-12-01", 14), []))!;
    expect(result).toMatchObject({ basis: "recent", sampleDays: 14, amount: 31 * 2_400 });
    const { peak, flat, valley } = result.periods!;
    expect(Math.abs(peak + flat + valley - result.amount)).toBeLessThan(3);
    expect(result.cost!.energyCents).toBe(1_488);
  });

  it("needs a week of recent data", () => {
    expect(estimate(dailyUse(hoursFrom("2026-12-01", 6), []))).toBeNull();
    expect(estimate(dailyUse(hoursFrom("2026-08-01", 30), []))).toBeNull();
  });

  it("asks for the hours when the prices need them", () => {
    const readings = [
      { day: "2026-12-01", amount: 0 },
      { day: "2026-12-21", amount: 100_000 },
    ];
    const three = { ...tariff, flatPrice: 0.1, valleyPrice: 0.05 };
    expect(estimate(dailyUse([], readings), three)).toMatchObject({ cost: null, needsHours: true });
    expect(estimate(dailyUse([], readings), null)).toMatchObject({ cost: null, needsHours: false });
  });

  it("does not fail when nothing was used", () => {
    const nothing = flatDay.map(() => 0);
    expect(estimate(dailyUse(hoursFrom("2026-12-01", 14, nothing), []))).toMatchObject({
      amount: 0,
      periods: { peak: 0, flat: 0, valley: 0 },
    });
  });
});

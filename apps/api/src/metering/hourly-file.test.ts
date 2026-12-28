import { describe, expect, it } from "vitest";
import { readHourlyFile } from "./hourly-file.ts";

const read = (text: string) => readHourlyFile(new TextEncoder().encode(text));
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** A file like the ones of the distributors, where hour `n` used `n` Wh. */
const file = (date: string, labels: (number | string)[], cups = "ES1") =>
  [
    "CUPS;Fecha;Hora;Consumo_kWh;Metodo_obtencion",
    ...labels.map(
      (label) => `${cups};${date};${label};0,${String(parseInt(`${label}`)).padStart(3, "0")};R`,
    ),
  ].join("\r\n");

describe("the file of hourly consumption", () => {
  it("reads the one of the distributors", () => {
    const { days, incomplete } = read(`\uFEFF${file("15/12/2026", range(1, 24))}\r\n`);
    expect(incomplete).toBe(0);
    expect(days.get("2026-12-15")).toEqual(range(1, 24));
  });

  it("reads the one of Datadis, with its own headers and dates", () => {
    const lines = range(1, 24).map(
      (hour) => `ES1,2026/12/15,${String(hour).padStart(2, "0")}:00,0.5,Real,0,0,0`,
    );
    const header =
      "cups,date,time,consumptionKWh,obtainMethod,surplusEnergyKWh,generationEnergyKWh,selfConsumptionEnergyKWh";
    expect(read([header, ...lines].join("\n")).days.get("2026-12-15")).toEqual(
      Array.from({ length: 24 }, () => 500),
    );
  });

  it("reads quoted cells with a decimal comma", () => {
    const lines = range(1, 24).map((hour) => `"15/12/2026","${hour}","1,25"`);
    expect(read(['"Fecha","Hora","AE_kWh"', ...lines].join("\n")).days.get("2026-12-15")![0]).toBe(
      1_250,
    );
  });

  it("knows when hours are named by their start", () => {
    expect(read(file("15/12/2026", range(0, 23))).days.get("2026-12-15")).toEqual(range(0, 23));
  });

  it("drops a midnight that belongs to the day before", () => {
    expect(read(file("15/12/2026", ["00:00", ...range(1, 24)])).days.get("2026-12-15")![0]).toBe(1);
  });

  it("adds up the hour that happens twice in autumn", () => {
    const hours = read(file("25/10/2026", [1, 2, 3, 3, ...range(4, 24)])).days.get("2026-10-25")!;
    expect(hours.slice(0, 4)).toEqual([1, 2, 6, 4]);
    const counted = read(file("25/10/2026", range(1, 25))).days.get("2026-10-25")!;
    expect(counted.slice(0, 4)).toEqual([1, 2, 7, 5]);
    expect(counted[23]).toBe(25);
  });

  it("takes the day of 23 hours in spring as whole", () => {
    const skipped = read(file("29/03/2026", [1, 2, ...range(4, 24)])).days.get("2026-03-29")!;
    expect(skipped.slice(0, 4)).toEqual([1, 2, 0, 4]);
    const counted = read(file("29/03/2026", range(1, 23))).days.get("2026-03-29")!;
    expect(counted.slice(0, 4)).toEqual([1, 2, 0, 3]);
    expect(counted[23]).toBe(23);
  });

  it("leaves out a day with missing hours", () => {
    const text = `${file("15/12/2026", range(1, 24))}\nES1;16/12/2026;1;0,1;R\nES1;16/12/2026;2;;R`;
    const { days, incomplete } = read(text);
    expect([...days.keys()]).toEqual(["2026-12-15"]);
    expect(incomplete).toBe(1);
  });

  it.each([
    ["another kind of file", "%PDF-1.7", "columns"],
    ["two supply points", `${file("15/12/2026", [1])}\nES2;15/12/2026;2;0,1;R`, "supply point"],
    ["quarters of an hour", file("15/12/2026", ["00:15"]), "one line per hour"],
    ["a day that does not exist", file("31/02/2026", [1]), "Line 2"],
    ["a negative amount", "Fecha;Hora;Consumo_kWh\n15/12/2026;1;-3", "Line 2"],
    ["no lines", "Fecha;Hora;Consumo_kWh\n", "no consumption"],
  ])("refuses %s", (_, text, message) => {
    expect(() => read(text)).toThrow(message);
  });
});

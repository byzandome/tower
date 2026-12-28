import { BadRequestException } from "../http/errors.ts";
import { isRealDay } from "../structure/time.ts";
import { gainsAnHour, losesAnHour } from "./calendar.ts";

/** The most days one file may bring: Datadis itself keeps two years. */
const MAX_DAYS = 2_000;
/** More than any home or shop uses in an hour, so the column is another one. */
const MAX_KWH_PER_HOUR = 1_000;

export interface HourlyFile {
  /** The Wh of the 24 hours of each complete day, by local time. */
  days: Map<string, number[]>;
  /** Days left out because some hour is missing. */
  incomplete: number;
}

const invalid = (message: string) => new BadRequestException(message);

/** The cells of a line, without the quotes around them. */
const cellsOf = (line: string, separator: string) =>
  (separator === ","
    ? [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map((match) => match[1]!)
    : line.split(separator)
  ).map((cell) =>
    cell
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .trim(),
  );

/** `Consumo_kWh` and `consumption kWh` are the same column in two exports. */
const plain = (header: string) =>
  header
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

function dayOf(text: string) {
  const [, year, month, date] = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(text) ?? [];
  if (year) return `${year}-${month}-${date}`;
  const [, d, m, y] = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(text) ?? [];
  return `${y}-${m}-${d}`;
}

interface Row {
  day: string;
  label: number;
  wh: number;
}

/**
 * Reads the hourly consumption that Datadis and the distributors let their customers download.
 * There is no one format, so the columns are found by their headers.
 */
export function readHourlyFile(content: Uint8Array): HourlyFile {
  const lines = new TextDecoder().decode(content).split(/\r?\n/);
  const header = lines[0] ?? "";
  const separator = [";", "\t", ","].find((candidate) => header.includes(candidate));
  const headers = separator ? cellsOf(header, separator).map(plain) : [];
  const column = (pattern: RegExp) => headers.findIndex((name) => pattern.test(name));
  const dayColumn = column(/^(fecha|date)$/);
  const hourColumn = column(/^(hora|time|hour)$/);
  const amountColumn = column(/^(consumo|consumption|ae)(kwh|wh)$/);
  const supplyColumn = column(/^cups$/);
  if (!separator || dayColumn < 0 || hourColumn < 0 || amountColumn < 0)
    throw invalid("The file needs the columns of date, hour and consumption in kWh");
  const factor = headers[amountColumn]!.endsWith("kwh") ? 1_000 : 1;

  const byDay = new Map<string, Row[]>();
  let supply: string | undefined;
  for (const [index, line] of lines.entries()) {
    if (index === 0 || !line.trim()) continue;
    const cells = cellsOf(line, separator);
    const amount = cells[amountColumn] ?? "";
    // An hour the distributor has not received yet.
    if (!amount) continue;
    const day = dayOf(cells[dayColumn] ?? "");
    const [, label, minutes = "00"] = /^(\d{1,2})(?::(\d{2}))?/.exec(cells[hourColumn] ?? "") ?? [];
    const value = /^\d+([.,]\d+)?$/.test(amount) ? Number(amount.replace(",", ".")) : Number.NaN;
    const wh = Math.round(value * factor);
    if (!isRealDay(day) || label === undefined || Number(label) > 25 || Number.isNaN(wh))
      throw invalid(`Line ${index + 1} cannot be read`);
    if (minutes !== "00") throw invalid("The file must have one line per hour");
    if (wh > MAX_KWH_PER_HOUR * 1_000)
      throw invalid(`Line ${index + 1} has too much consumption for one hour`);
    if (supplyColumn >= 0) {
      supply ??= cells[supplyColumn];
      if (supply !== cells[supplyColumn])
        throw invalid("The file has more than one supply point; upload one at a time");
    }
    const rows = byDay.get(day) ?? [];
    rows.push({ day, label: Number(label), wh });
    byDay.set(day, rows);
  }
  if (byDay.size === 0) throw invalid("The file has no consumption");
  if (byDay.size > MAX_DAYS) throw invalid("The file has too many days");

  // Most exports name an hour by its end, 1 to 24; some by its start, 0 to 23.
  const all = [...byDay.values()].flat();
  const byStart = all.some(({ label }) => label === 0) && all.every(({ label }) => label < 24);
  const days = new Map<string, number[]>();
  for (const [day, rows] of byDay) {
    const hours = hoursOf(day, rows, byStart);
    if (hours) days.set(day, hours);
  }
  return { days, incomplete: byDay.size - days.size };
}

/** The 24 clock hours of a day, or nothing when some are missing. */
function hoursOf(day: string, rows: Row[], byStart: boolean) {
  const labels = new Set(rows.map(({ label }) => label));
  const last = Math.max(...labels);
  const short = losesAnHour(day);
  // On the two days the clock changes, some exports count the hours that passed, 1 to 23 or 25.
  const counted = !byStart && ((short && last === 23 && labels.has(3)) || last === 25);
  const hours = Array.from<number | undefined>({ length: 24 });
  for (const { label, wh } of rows) {
    let hour = byStart ? label : label - 1;
    if (counted && short && hour >= 2) hour += 1;
    if (counted && !short && hour >= 3) hour -= 1;
    // A `00:00` in a file that already names midnight `24:00` belongs to the day before.
    if (hour < 0 || hour > 23) continue;
    // The hour that happens twice in autumn adds up; elsewhere the last line corrects the first.
    const twice = gainsAnHour(day) && hour === 2;
    hours[hour] = twice ? (hours[hour] ?? 0) + wh : wh;
  }
  const missing = hours.filter((wh) => wh === undefined).length;
  return missing <= (short ? 1 : 0) ? hours.map((wh) => wh ?? 0) : undefined;
}

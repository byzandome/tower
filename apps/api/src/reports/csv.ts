export type Cell = string | number | boolean | Date | null | undefined;

/**
 * Turns rows into CSV that spreadsheets open safely: a text cell that starts like a formula gets
 * a leading apostrophe, so `=HYPERLINK(...)` in a name stays text.
 */
export function toCsv(headers: string[], rows: Cell[][]): string {
  const cell = (value: Cell): string => {
    if (value === null || value === undefined) return "";
    let text = value instanceof Date ? value.toISOString() : String(value);
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Cents as euros with two decimals, for a spreadsheet. */
export const euros = (cents: number) => (cents / 100).toFixed(2);

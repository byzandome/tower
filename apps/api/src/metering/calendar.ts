/** Calendar days as `YYYY-MM-DD` text, which sorts by date and has no time zone. */

const date = (day: string) => new Date(`${day}T00:00:00Z`);

export const addDays = (day: string, days: number) =>
  new Date(date(day).getTime() + days * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) =>
  Math.round((date(to).getTime() - date(from).getTime()) / 86_400_000);

export const monthOf = (day: string) => day.slice(0, 7);

/** The month `offset` months away from this one, both as `YYYY-MM`. */
export function addMonths(month: string, offset: number) {
  const moved = date(`${month}-01`);
  moved.setUTCMonth(moved.getUTCMonth() + offset);
  return monthOf(moved.toISOString());
}

export const daysInMonth = (month: string) =>
  daysBetween(`${month}-01`, `${addMonths(month, 1)}-01`);

/** 0 is Sunday. */
export const weekday = (day: string) => date(day).getUTCDay();

const isLastSundayOf = (month: string, day: string) =>
  day.slice(5, 7) === month && weekday(day) === 0 && monthOf(addDays(day, 7)) !== monthOf(day);

/** The day of 23 hours, everywhere in the European Union. */
export const losesAnHour = (day: string) => isLastSundayOf("03", day);

/** The day of 25 hours. */
export const gainsAnHour = (day: string) => isLastSundayOf("10", day);

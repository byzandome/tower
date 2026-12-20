// Prisma reads `date` and `time` columns as JavaScript dates. The API and its clients use plain
// strings ("2026-12-25" and "08:00:00"), so every read and write of those columns goes through here.

/** `2026-12-25` as the Date Prisma writes to a `date` column. */
export const dayToDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** The `2026-12-25` of a `date` column. */
export const dateToDay = (date: Date) => date.toISOString().slice(0, 10);

/** `08:00` or `08:00:00` as the Date Prisma writes to a `time` column. */
export const clockToDate = (clock: string) =>
  new Date(`1970-01-01T${clock.length === 5 ? `${clock}:00` : clock}.000Z`);

/** The `08:00:00` of a `time` column. */
export const dateToClock = (date: Date) => date.toISOString().slice(11, 19);

import type { Locale } from "../translate.ts";
import type { T } from "./kit.tsx";

export const formatTime = (locale: Locale, timeZone: string, instant: string) =>
  new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone }).format(new Date(instant));

/** The clocks of the Building count, wherever the person is. */
export function formatWhen(t: T, locale: Locale, timeZone: string, from: string, to: string) {
  const day = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone,
  }).format(new Date(from));
  return t("reservations.when", {
    day,
    from: formatTime(locale, timeZone, from),
    to: formatTime(locale, timeZone, to),
  });
}

/** `1 h 30 min`, which both languages write the same. */
export const formatDuration = (minutes: number) =>
  [minutes >= 60 && `${Math.floor(minutes / 60)} h`, minutes % 60 > 0 && `${minutes % 60} min`]
    .filter(Boolean)
    .join(" ");

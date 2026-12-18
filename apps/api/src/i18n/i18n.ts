import en from "@tower/i18n/en.json" with { type: "json" };
import es from "@tower/i18n/es.json" with { type: "json" };

export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

export const isLocale = (value: unknown): value is Locale =>
  typeof value === "string" && (LOCALES as readonly string[]).includes(value);

const catalogs: Record<Locale, Record<string, string>> = { en, es };

/**
 * A string of the shared catalog (packages/i18n) in a language, with `{name}` placeholders filled.
 * A key missing in a language falls back to English, and a missing key to the key itself, so a
 * gap shows up as odd text rather than as a failure.
 */
export function t(locale: Locale, key: string, params: Record<string, string> = {}) {
  const text = catalogs[locale][key] ?? catalogs[DEFAULT_LOCALE][key] ?? key;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => params[name] ?? placeholder);
}

/** A person-friendly date and time, in UTC until Buildings carry the zone into messages. */
export const formatInstant = (locale: Locale, iso: string) =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(iso));

/** The text a notification shows, written from its kind and data in the reader's language. */
export function renderNotification(locale: Locale, kind: string, data: Record<string, string>) {
  const params: Record<string, string> = { ...data };
  if (data.startsAt) params.time = formatInstant(locale, data.startsAt);
  if (data.endsAt) params.time = formatInstant(locale, data.endsAt);
  return {
    title: t(locale, `notification.${kind}.title`, params),
    body: t(locale, `notification.${kind}.body`, params),
  };
}

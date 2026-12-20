export const LOCALES = ["en", "es"] as const;
export const SOURCE_LOCALE = "en";

export type Locale = (typeof LOCALES)[number];
export type Entry = Record<Locale, string> & { comment?: string };
export type Catalog = Record<string, Entry>;

const PLACEHOLDER = /\{(\w+)\}/g;

export function placeholders(text: string) {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1]);
}

/** Fails when a locale is missing or the translations disagree on placeholders. Takes unchecked JSON, so every locale may be absent. */
export function validate(catalog: Record<string, Partial<Entry>>) {
  const errors: string[] = [];
  for (const [key, entry] of Object.entries(catalog)) {
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(key))
      errors.push(`${key}: key must be dotted lower snake case`);
    for (const locale of LOCALES) {
      if (typeof entry[locale] !== "string" || entry[locale] === "")
        errors.push(`${key}: missing ${locale}`);
    }
    const expected = placeholders(entry[SOURCE_LOCALE] ?? "")
      .sort((a, b) => a.localeCompare(b))
      .join();
    for (const locale of LOCALES) {
      if (
        placeholders(entry[locale] ?? "")
          .sort((a, b) => a.localeCompare(b))
          .join() !== expected
      )
        errors.push(`${key}: ${locale} placeholders differ from ${SOURCE_LOCALE}`);
    }
  }
  return errors;
}

/** Positional format specifiers, numbered by first appearance in the source string. */
function positional(text: string, source: string, spec: (n: number) => string) {
  const order = [...new Set(placeholders(source))];
  return text.replace(PLACEHOLDER, (_, name: string) => spec(order.indexOf(name) + 1));
}

export function toXcstrings(catalog: Catalog) {
  const strings: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(catalog)) {
    const localizations: Record<string, unknown> = {};
    for (const locale of LOCALES) {
      localizations[locale] = {
        stringUnit: {
          state: "translated",
          value: positional(entry[locale], entry[SOURCE_LOCALE], (n) => `%${n}$@`),
        },
      };
    }
    strings[key] = { ...(entry.comment ? { comment: entry.comment } : {}), localizations };
  }
  return `${JSON.stringify({ sourceLanguage: SOURCE_LOCALE, strings, version: "1.0" }, null, 2)}\n`;
}

// Backslash first, so the escapes added after it are not escaped again.
const xml = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"');

export function toAndroidXml(catalog: Catalog, locale: Locale) {
  const lines = Object.entries(catalog).map(([key, entry]) => {
    const value = positional(entry[locale], entry[SOURCE_LOCALE], (n) => `%${n}$s`);
    return `    <string name="${key.replaceAll(".", "_")}">${xml(value)}</string>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- Do not edit directly, this file was auto-generated. -->\n<resources>\n${lines.join("\n")}\n</resources>\n`;
}

export function toWebJson(catalog: Catalog, locale: Locale) {
  const flat = Object.fromEntries(
    Object.entries(catalog).map(([key, entry]) => [key, entry[locale]]),
  );
  return `${JSON.stringify(flat, null, 2)}\n`;
}

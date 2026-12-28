import en from "@tower/i18n/en.json" with { type: "json" };
import es from "@tower/i18n/es.json" with { type: "json" };

export type Locale = "en" | "es";
export type MessageKey = keyof typeof en;

/** Texts of the shared catalog (ADR 0011). */
export function translator(locale: Locale) {
  const messages: Record<MessageKey, string> = locale === "es" ? es : en;
  return (key: MessageKey, values: Record<string, string> = {}) =>
    messages[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
}

"use client";

import type { Locale } from "@tower/zone";
import { translator } from "@tower/zone/translate";
import { Field, formatDay, styles, signInAgain } from "@tower/zone/ui";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

const MAX_BYTES = 10 * 1024 * 1024;

interface Saved {
  days: number;
  incomplete: number;
  from: string;
  to: string;
}

/** Sends the file of hourly consumption, and says what of it could be used. */
export function HoursForm({ locale, meterId }: { locale: Locale; meterId: string }) {
  const t = translator(locale);
  const router = useRouter();
  const [state, setState] = useState<"ready" | "sending" | Saved | { error: string }>("ready");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("file");
    if (!(file instanceof File)) return;
    if (file.size > MAX_BYTES) return setState({ error: t("meter.hours.too_big") });
    setState("sending");
    const response = await fetch(`/api/me/meters/${meterId}/hours`, {
      method: "PUT",
      headers: { "content-type": "text/csv" },
      body: file,
    }).catch(() => undefined);
    if (response?.ok) {
      setState((await response.json()) as Saved);
      form.reset();
      router.refresh();
      return;
    }
    if (response?.status === 401) signInAgain();
    const byStatus: Record<number, string> = {
      400: t("meter.hours.invalid"),
      401: t("session.expired"),
      413: t("meter.hours.too_big"),
    };
    setState({ error: byStatus[response?.status ?? 0] ?? t("session.unavailable") });
  }

  const saved = typeof state === "object" && "days" in state ? state : undefined;
  return (
    <form className={styles.form} onSubmit={send}>
      <p className={styles.soft}>{t("meter.hours.explain")}</p>
      <Field
        label={t("meter.hours.file")}
        name="file"
        type="file"
        accept=".csv,text/csv"
        required
      />
      {typeof state === "object" && "error" in state && (
        <p role="alert" className={styles.alert}>
          {state.error}
        </p>
      )}
      <button className={styles.button} disabled={state === "sending"}>
        {t("meter.hours.submit")}
      </button>
      <p role="status" className={styles.done} hidden={!saved}>
        {saved &&
          t("meter.hours.done", {
            days: String(saved.days),
            from: formatDay(locale, saved.from),
            to: formatDay(locale, saved.to),
          })}
        {saved &&
          saved.incomplete > 0 &&
          ` ${t("meter.hours.incomplete", { days: String(saved.incomplete) })}`}
      </p>
    </form>
  );
}

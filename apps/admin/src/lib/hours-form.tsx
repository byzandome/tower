"use client";

import { type Locale, translator } from "@tower/zone/translate";
import { styles } from "@tower/zone/ui";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import admin from "./admin.module.css";
import { send } from "./send.ts";
import type { BuildingDetail } from "./workplace.ts";

/** Weekdays as the API counts them, from Monday. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** 4 January 1970 was a Sunday. */
const nameOf = (locale: Locale, weekday: number) =>
  new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
    Date.UTC(1970, 0, 4 + weekday),
  );

/** The week of a Building. It is saved whole, so a day that is not marked is closed. */
export function OpeningHours(props: {
  locale: Locale;
  action: string;
  hours: BuildingDetail["openingHours"];
  canManage: boolean;
}) {
  const { locale, canManage } = props;
  const t = translator(locale);
  const router = useRouter();
  const [week, setWeek] = useState(() =>
    WEEK.map((weekday) => {
      const found = props.hours.find((hours) => hours.weekday === weekday);
      return {
        weekday,
        open: Boolean(found),
        opensAt: found?.opensAt.slice(0, 5) ?? "08:00",
        closesAt: found?.closesAt.slice(0, 5) ?? "22:00",
      };
    }),
  );
  const [state, setState] = useState<"ready" | "sending" | "done" | { error: string }>("ready");

  function change(weekday: number, changes: object) {
    setState("ready");
    setWeek((now) => now.map((day) => (day.weekday === weekday ? { ...day, ...changes } : day)));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const days = week
      .filter(({ open }) => open)
      .map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt, closesAt }));
    if (days.some(({ opensAt, closesAt }) => opensAt >= closesAt))
      return setState({ error: t("hours.order") });
    setState("sending");
    const problem = await send(t, "PUT", props.action, { days });
    setState(problem ? { error: problem } : "done");
    if (!problem) router.refresh();
  }

  return (
    <section className={styles.panel}>
      <h2>{t("hours.title")}</h2>
      <p className={styles.soft}>{t("hours.explain")}</p>
      <form className={styles.form} onSubmit={save}>
        <ul className={admin.week}>
          {week.map(({ weekday, open, opensAt, closesAt }) => {
            const day = nameOf(locale, weekday);
            return (
              <li key={weekday}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={t("hours.open", { day })}
                    checked={open}
                    disabled={!canManage}
                    onChange={(event) => change(weekday, { open: event.currentTarget.checked })}
                  />
                  {day}
                </label>
                {open ? (
                  <span>
                    <input
                      type="time"
                      required
                      aria-label={t("hours.from", { day })}
                      value={opensAt}
                      disabled={!canManage}
                      onChange={(event) => change(weekday, { opensAt: event.currentTarget.value })}
                    />
                    <input
                      type="time"
                      required
                      aria-label={t("hours.to", { day })}
                      value={closesAt}
                      disabled={!canManage}
                      onChange={(event) => change(weekday, { closesAt: event.currentTarget.value })}
                    />
                  </span>
                ) : (
                  <span className={styles.soft}>{t("hours.closed")}</span>
                )}
              </li>
            );
          })}
        </ul>
        {typeof state === "object" && (
          <p role="alert" className={styles.alert}>
            {state.error}
          </p>
        )}
        {canManage && (
          <button className={styles.button} disabled={state === "sending"}>
            {t("hours.submit")}
          </button>
        )}
        <p role="status" className={styles.done} hidden={state !== "done"}>
          {state === "done" && t("common.saved")}
        </p>
      </form>
    </section>
  );
}

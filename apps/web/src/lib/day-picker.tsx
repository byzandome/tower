"use client";

import type { Locale } from "@tower/zone";
import { translator } from "@tower/zone/translate";
import { Field, styles } from "@tower/zone/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import own from "./reservations.module.css";

const DAY = 86_400_000;
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The week of the chosen day, counted from the first that can be reserved, and a way to the rest. */
export function DayPicker(props: {
  locale: Locale;
  path: string;
  day: string;
  first: string;
  last: string;
}) {
  const { locale, path, day } = props;
  const t = translator(locale);
  const router = useRouter();
  const [first, last, chosen] = [props.first, props.last, day].map((d) =>
    Date.parse(`${d}T00:00:00Z`),
  ) as [number, number, number];
  const week = first + Math.floor((chosen - first) / (7 * DAY)) * 7 * DAY;
  const days = Array.from({ length: 7 }, (_, n) => week + n * DAY).filter(
    (time) => time >= first && time <= last,
  );
  const show = (time: number, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(time);
  const to = (time: number) => `${path}?day=${toDay(time)}`;
  return (
    <div className={styles.group}>
      <ul className={own.week} aria-label={t("reserve.day")}>
        {days.map((time) => (
          <li key={time}>
            <Link
              className={own.day}
              href={to(time)}
              scroll={false}
              prefetch={false}
              aria-current={time === chosen ? "date" : undefined}
              aria-label={show(time, { weekday: "long", day: "numeric", month: "long" })}
            >
              {show(time, { weekday: "short" })}
              <strong>{show(time, { day: "numeric" })}</strong>
              {show(time, { month: "short" })}
            </Link>
          </li>
        ))}
      </ul>
      {last - first >= 7 * DAY && (
        <div className={own.turn}>
          <nav aria-label={t("reserve.day.other")}>
            {week > first && (
              <Link href={to(week - 7 * DAY)} scroll={false} prefetch={false}>
                {t("reserve.days.before")}
              </Link>
            )}
            {week + 7 * DAY <= last && (
              <Link href={to(week + 7 * DAY)} scroll={false} prefetch={false}>
                {t("reserve.days.after")}
              </Link>
            )}
          </nav>
          <Field
            key={day}
            label={t("reserve.day.other")}
            type="date"
            min={props.first}
            max={props.last}
            defaultValue={day}
            onChange={(event) => {
              const { value, validity } = event.currentTarget;
              // Typing a year goes through years that are out of range.
              if (value && validity.valid) router.push(`${path}?day=${value}`, { scroll: false });
            }}
          />
        </div>
      )}
    </div>
  );
}

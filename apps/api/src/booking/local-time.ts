const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface LocalParts {
  /** YYYY-MM-DD in the zone. */
  day: string;
  /** 0 is Sunday, as in the Building's opening hours. */
  weekday: number;
  /** HH:MM in the zone. */
  time: string;
}

/** The wall-clock date and time an instant has in an IANA time zone. */
export function localParts(timeZone: string, instant: Date): LocalParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAYS.indexOf(parts.weekday!),
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** The instant at which the clocks of a zone show this day and time (HH:MM). */
export function instantAt(timeZone: string, day: string, time: string): Date {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  let instant = wanted;
  // The offset depends on the instant looked for, so a second pass settles the days it changes.
  for (let pass = 0; pass < 2; pass++) {
    const shown = localParts(timeZone, new Date(instant));
    instant += wanted - Date.parse(`${shown.day}T${shown.time}:00Z`);
  }
  return new Date(instant);
}

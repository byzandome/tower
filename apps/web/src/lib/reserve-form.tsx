"use client";

import type { Locale } from "@tower/zone";
import { translator } from "@tower/zone/translate";
import {
  Field,
  formatDuration,
  formatEuros,
  formatTime,
  formatWhen,
  Select,
  styles,
  signInAgain,
} from "@tower/zone/ui";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import type { Availability, ReservableService } from "./reservations.tsx";
import own from "./reservations.module.css";

const minutesBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;

/** The values of the Service's own fields, with the type each one has. */
function fieldsOf(form: HTMLFormElement, defined: ReservableService["customFields"]) {
  const data = new FormData(form);
  const values: Record<string, unknown> = {};
  for (const { key, type } of defined) {
    const raw = data.get(`field.${key}`);
    const text = typeof raw === "string" ? raw.trim() : "";
    if (type === "boolean") values[key] = text !== "";
    else if (text) values[key] = type === "number" ? Number(text) : text;
  }
  return values;
}

function Options({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className={own.options}>
      <legend>{legend}</legend>
      <div className={own.pills}>{children}</div>
    </fieldset>
  );
}

/** Choosing one of the free times of a day and reserving it. */
export function ReserveForm(props: {
  locale: Locale;
  service: ReservableService;
  resources: Availability["resources"];
}) {
  const { locale, service, resources } = props;
  const { timeZone } = service.building;
  const t = translator(locale);
  const router = useRouter();
  const [resourceId, setResourceId] = useState(
    (resources.find(({ starts }) => starts.some(({ ends }) => ends.length > 0)) ?? resources[0])
      ?.id,
  );
  const [startsAt, setStartsAt] = useState<string>();
  const [endsAt, setEndsAt] = useState<string>();
  const [state, setState] = useState<"ready" | "sending" | { error: string }>("ready");

  // What was chosen may be gone after someone else took it and the page was read again.
  const resource = resources.find(({ id }) => id === resourceId) ?? resources[0];
  const start = resource?.starts.find((s) => s.startsAt === startsAt && s.ends.length > 0);
  const end = start?.ends.find((e) => e.endsAt === endsAt) ?? start?.ends[0];
  if (!resource) return null;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!start || !end) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setState("sending");
    const response = await fetch(`/api/organizations/${service.organizationId}/reservations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        resourceId: resource!.id,
        clientAccountId: data.get("clientAccountId") ?? service.clientAccounts[0]!.id,
        startsAt: start.startsAt,
        endsAt: end.endsAt,
        seats: Number(data.get("seats") ?? 1),
        fields: fieldsOf(form, service.customFields),
      }),
    }).catch(() => undefined);
    if (response?.ok) {
      const { id } = (await response.json()) as { id: string };
      router.push(`/reservations?done=${id}`);
      return;
    }
    if (response?.status === 401) signInAgain();
    const byStatus: Record<number, string> = {
      400: t("reserve.invalid"),
      401: t("session.expired"),
      403: t("form.forbidden"),
      409: t("reserve.taken"),
    };
    setState({ error: byStatus[response?.status ?? 0] ?? t("session.unavailable") });
    if (response?.status === 400 || response?.status === 409) router.refresh();
  }

  const slots =
    start && end ? minutesBetween(start.startsAt, end.endsAt) / service.booking.slotMinutes : 0;
  const costCents = slots * service.booking.pricePerSlotCents;
  return (
    <form className={styles.form} onSubmit={send}>
      {resources.length > 1 && (
        <Options legend={t("reserve.resource")}>
          {resources.map(({ id, name }) => (
            <label key={id} className={own.pill}>
              <input
                type="radio"
                name="_resource"
                checked={id === resource.id}
                onChange={() => setResourceId(id)}
              />
              {name}
            </label>
          ))}
        </Options>
      )}
      {resource.starts.some(({ ends }) => ends.length > 0) ? (
        <Options legend={t("reserve.start")}>
          {resource.starts.map((option) => (
            <label key={option.startsAt} className={own.pill}>
              <input
                type="radio"
                name="_start"
                required
                disabled={option.ends.length === 0}
                checked={option.startsAt === start?.startsAt}
                onChange={() => {
                  setStartsAt(option.startsAt);
                  setEndsAt(undefined);
                  setState("ready");
                }}
              />
              {formatTime(locale, timeZone, option.startsAt)}
              {option.ends.length === 0 && (
                <span className={own.hidden}>, {t("reserve.start.taken")}</span>
              )}
            </label>
          ))}
        </Options>
      ) : (
        <p>{t("reserve.full")}</p>
      )}
      {start && end && (
        <>
          {start.ends.length > 1 && (
            <Options legend={t("reserve.lasting")}>
              {start.ends.map((option) => (
                <label key={option.endsAt} className={own.pill}>
                  <input
                    type="radio"
                    name="_end"
                    checked={option.endsAt === end.endsAt}
                    onChange={() => setEndsAt(option.endsAt)}
                  />
                  {formatDuration(minutesBetween(start.startsAt, option.endsAt))}
                </label>
              ))}
            </Options>
          )}
          <div className={styles.fields}>
            {resource.capacity > 1 && (
              <Field
                label={t("reserve.seats")}
                hint={t("reserve.seats.left", { seats: String(end.seatsLeft) })}
                name="seats"
                type="number"
                inputMode="numeric"
                min={1}
                max={end.seatsLeft}
                defaultValue={1}
                required
              />
            )}
            {service.clientAccounts.length > 1 && (
              <Select
                label={t("reserve.account")}
                name="clientAccountId"
                options={service.clientAccounts.map(({ id, name }) => ({ value: id, label: name }))}
              />
            )}
            {service.customFields.map((field) => (
              <CustomField
                key={field.key}
                field={field}
                yes={t("reserve.yes")}
                optional={t("common.optional")}
              />
            ))}
          </div>
          <div>
            <p className={own.summary} aria-live="polite">
              {formatWhen(t, locale, timeZone, start.startsAt, end.endsAt)}
            </p>
            {costCents > 0 && (
              <p>
                {t("reserve.cost", { amount: formatEuros(locale, costCents) })}{" "}
                <span className={styles.soft}>
                  {service.cancellationPolicy.length === 0
                    ? t("reserve.refund.none")
                    : service.cancellationPolicy
                        .map(({ hoursBefore, refundPercent }) =>
                          t("reserve.refund", {
                            hours: String(hoursBefore),
                            percent: String(refundPercent),
                          }),
                        )
                        .join(" ")}
                </span>
              </p>
            )}
          </div>
        </>
      )}
      {typeof state === "object" && (
        <p role="alert" className={styles.alert}>
          {state.error}
        </p>
      )}
      {start && (
        <button className={styles.button} disabled={state === "sending"}>
          {t("reserve.submit")}
        </button>
      )}
    </form>
  );
}

function CustomField(props: {
  field: ReservableService["customFields"][number];
  yes: string;
  optional: string;
}) {
  const { key, label, type, required, options } = props.field;
  const name = `field.${key}`;
  const shown = required || type === "boolean" ? label : `${label} (${props.optional})`;
  if (type === "select")
    return (
      <Select
        label={shown}
        name={name}
        options={[
          ...(required ? [] : [{ value: "", label: "" }]),
          ...(options ?? []).map((value) => ({ value, label: value })),
        ]}
      />
    );
  if (type === "boolean")
    return (
      <fieldset className={styles.party}>
        <legend>{label}</legend>
        <div className={styles.choice}>
          <label>
            <input type="checkbox" name={name} />
            {props.yes}
          </label>
        </div>
      </fieldset>
    );
  return (
    <Field
      label={shown}
      name={name}
      type={type}
      step={type === "number" ? "any" : undefined}
      required={required}
    />
  );
}

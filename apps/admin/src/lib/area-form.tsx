"use client";

import { type Locale, translator } from "@tower/zone/translate";
import { Field, Select, styles } from "@tower/zone/ui";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { Area, Space } from "./areas.ts";
import { type Query, withQuery } from "./query.ts";
import { send } from "./send.ts";

type State = "ready" | "sending" | "done" | { error: string };

/** What went wrong with the last attempt, or that it was saved. */
function Outcome({ state, saved }: { state: State; saved: string }) {
  return (
    <>
      {typeof state === "object" && (
        <p role="alert" className={styles.alert}>
          {state.error}
        </p>
      )}
      <p role="status" className={styles.done} hidden={state !== "done"}>
        {state === "done" && saved}
      </p>
    </>
  );
}

const textOf = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
};

/**
 * Adds an area or changes one. People think in minutes and hours; the API counts in slots, so the
 * shortest and the longest have to be whole ones.
 */
export function AreaForm(props: {
  locale: Locale;
  organizationId: string;
  /** Where a new one can be. */
  buildings: { id: string; name: string }[];
  area?: Area;
  path: string;
  query: Query;
}) {
  const { locale, buildings, area } = props;
  const t = translator(locale);
  const router = useRouter();
  const [state, setState] = useState<State>("ready");
  const slot = area?.slotMinutes ?? 60;
  const path = `/organizations/${props.organizationId}/services`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const number = (name: string) => Number(textOf(data, name));
    const slotMinutes = number("slot");
    const [shortest, longest] = [number("min"), number("max")];
    if (shortest % slotMinutes !== 0 || longest % slotMinutes !== 0 || longest < shortest)
      return setState({ error: t("areas.multiples", { minutes: String(slotMinutes) }) });
    const name = textOf(data, "name");
    const service = {
      name,
      description: textOf(data, "description") || undefined,
      reservable: true,
      requestable: area?.requestable ?? false,
      active: area ? textOf(data, "active") === "true" : true,
      booking: {
        slotMinutes,
        minSlots: shortest / slotMinutes,
        maxSlots: longest / slotMinutes,
        pricePerSlotCents: Math.round(number("price") * 100),
        advanceDays: number("advance"),
        leadMinutes: Math.round(number("lead") * 60),
        bufferMinutes: number("buffer"),
      },
    };
    setState("sending");
    const problem = area
      ? await send(t, "PUT", `${path}/${area.id}`, service, "areas.conflict")
      : await send(
          t,
          "POST",
          path,
          {
            ...service,
            buildingId: textOf(data, "buildingId"),
            // The area is its only space until someone adds another.
            resources: [{ name, capacity: number("capacity") }],
          },
          "areas.conflict",
        );
    setState(problem ? { error: problem } : "done");
    if (problem) return;
    if (!area) router.push(withQuery(props.path, props.query, { open: undefined }));
    router.refresh();
  }

  const whole = { type: "number", inputMode: "numeric", required: true } as const;
  return (
    <form className={styles.form} onSubmit={save}>
      <div className={styles.fields}>
        {!area && (
          <Select
            label={t("table.building")}
            name="buildingId"
            defaultValue={props.query.buildingId}
            options={buildings.map(({ id, name }) => ({ value: id, label: name }))}
          />
        )}
        <Field
          label={t("common.name")}
          name="name"
          required
          maxLength={120}
          defaultValue={area?.name}
        />
        <Field
          label={`${t("areas.description")} (${t("common.optional")})`}
          name="description"
          maxLength={2000}
          defaultValue={area?.description ?? undefined}
        />
        {area ? (
          <Select
            label={t("areas.active")}
            hint={t("areas.active.explain")}
            name="active"
            defaultValue={String(area.active)}
            options={[
              { value: "true", label: t("areas.active.yes") },
              { value: "false", label: t("areas.active.no") },
            ]}
          />
        ) : (
          <Field
            {...whole}
            label={t("areas.capacity")}
            hint={t("areas.capacity.hint")}
            name="capacity"
            min={1}
            max={10_000}
            defaultValue={1}
          />
        )}
      </div>
      <h3>{t("areas.rules")}</h3>
      <div className={styles.fields}>
        <Field
          {...whole}
          label={t("areas.slot")}
          hint={t("areas.slot.hint")}
          name="slot"
          min={5}
          max={1440}
          defaultValue={slot}
        />
        <Field
          {...whole}
          label={t("areas.min")}
          name="min"
          min={5}
          defaultValue={(area?.minSlots ?? 1) * slot}
        />
        <Field
          {...whole}
          label={t("areas.max")}
          name="max"
          min={5}
          defaultValue={(area?.maxSlots ?? 2) * slot}
        />
        <Field
          {...whole}
          label={t("areas.advance")}
          name="advance"
          min={0}
          max={730}
          defaultValue={area?.advanceDays ?? 30}
        />
        <Field
          {...whole}
          label={t("areas.lead")}
          name="lead"
          min={0}
          max={1000}
          step="any"
          inputMode="decimal"
          defaultValue={(area?.leadMinutes ?? 60) / 60}
        />
        <Field
          {...whole}
          label={t("areas.buffer")}
          name="buffer"
          min={0}
          max={1440}
          defaultValue={area?.bufferMinutes ?? 0}
        />
        <Field
          {...whole}
          label={t("areas.price_per_slot")}
          hint={t("areas.price_per_slot.hint")}
          name="price"
          min={0}
          step="0.01"
          inputMode="decimal"
          defaultValue={(area?.pricePerSlotCents ?? 0) / 100}
        />
      </div>
      <button className={styles.button} disabled={state === "sending"}>
        {area ? t("common.save") : t("areas.add")}
      </button>
      <Outcome state={state} saved={t("common.saved")} />
    </form>
  );
}

/** Adds a space to an area or changes one of those it has. */
export function SpaceForm(props: { locale: Locale; action: string; space?: Space }) {
  const { space } = props;
  const t = translator(props.locale);
  const router = useRouter();
  const [state, setState] = useState<State>("ready");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = { name: textOf(data, "name"), capacity: Number(textOf(data, "capacity")) };
    setState("sending");
    const problem = space
      ? await send(
          t,
          "PUT",
          `${props.action}/${space.id}`,
          { ...body, active: textOf(data, "active") === "true" },
          "areas.spaces.conflict",
        )
      : await send(t, "POST", props.action, body, "areas.spaces.conflict");
    setState(problem ? { error: problem } : "done");
    if (problem) return;
    if (!space) form.reset();
    router.refresh();
  }

  return (
    <form className={styles.form} onSubmit={save}>
      <div className={styles.fields}>
        <Field
          label={t("common.name")}
          name="name"
          required
          maxLength={120}
          defaultValue={space?.name}
        />
        <Field
          label={t("areas.capacity")}
          hint={t("areas.capacity.hint")}
          name="capacity"
          type="number"
          inputMode="numeric"
          min={1}
          max={10_000}
          required
          defaultValue={space?.capacity ?? 1}
        />
        {space && (
          <Select
            label={t("areas.active")}
            name="active"
            defaultValue={String(space.active)}
            options={[
              { value: "true", label: t("areas.active.yes") },
              { value: "false", label: t("areas.active.no") },
            ]}
          />
        )}
      </div>
      <button className={styles.button} disabled={state === "sending"}>
        {space ? t("common.save") : t("areas.spaces.add")}
      </button>
      <Outcome state={state} saved={t("common.saved")} />
    </form>
  );
}

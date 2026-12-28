import { Field, Select, type T, type Unit, UNIT_KINDS } from "@tower/zone/ui";
import type { Floor } from "./workplace.ts";

/** What describes a Unit, to add one or to correct it. */
export function UnitFields({ t, floors, unit }: { t: T; floors: Floor[]; unit?: Unit }) {
  return (
    <>
      <Field
        label={t("units.name")}
        name="name"
        required
        maxLength={60}
        defaultValue={unit?.name}
      />
      <Select
        label={t("units.kind")}
        name="kind"
        defaultValue={unit?.kind}
        options={UNIT_KINDS.map((value) => ({ value, label: t(`units.kind.${value}`) }))}
      />
      <Select
        label={t("units.floor")}
        name="floorId"
        defaultValue={unit?.floorId ?? ""}
        options={[
          { value: "", label: t("floors.none") },
          ...floors.map((floor) => ({ value: floor.id, label: floor.name })),
        ]}
      />
      <Field
        label={`${t("units.cadastral")} (${t("common.optional")})`}
        hint={t("units.cadastral.hint")}
        name="cadastralReference"
        pattern="[0-9A-Z]{20}"
        maxLength={20}
        defaultValue={unit?.cadastralReference ?? undefined}
      />
    </>
  );
}

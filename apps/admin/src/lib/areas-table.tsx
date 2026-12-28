"use client";

import { formatDuration, formatEuros } from "@tower/zone/ui";
import { type Locale, translator } from "@tower/zone/translate";
import { useMemo } from "react";
import type { Area } from "./areas.ts";
import { type Column, DataTable, type TableProps } from "./data-table.tsx";
import { State } from "./table.tsx";

type Row = Area & { building: string };

export function AreasTable(props: TableProps<Row> & { locale: Locale }) {
  const { locale, ...rest } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const columns = useMemo<Column<Row>[]>(
    () => [
      { id: "name", label: t("common.name"), size: 190, cell: (row) => row.name },
      { id: "building", label: t("table.building"), size: 160, cell: (row) => row.building },
      {
        id: "state",
        label: t("table.state"),
        size: 110,
        cell: (row) => (
          <State light={row.active ? "lit" : "shut"}>
            {t(row.active ? "areas.active.yes" : "areas.active.no")}
          </State>
        ),
      },
      {
        id: "capacity",
        label: t("areas.capacity"),
        size: 150,
        cell: (row) => {
          const open = row.resources.filter(({ active }) => active);
          const seats = Math.max(1, ...open.map(({ capacity }) => capacity));
          const count = open.length;
          return [
            count > 1 && t("areas.capacity.spaces", { count: String(count) }),
            seats > 1
              ? t("areas.capacity.shared", { seats: String(seats) })
              : count === 1 && t("areas.capacity.whole"),
          ]
            .filter(Boolean)
            .join(", ");
        },
      },
      {
        id: "lasts",
        label: t("areas.lasts"),
        size: 140,
        cell: (row) =>
          [...new Set([row.minSlots, row.maxSlots])]
            .map((slots) => formatDuration(slots! * row.slotMinutes!))
            .join(" – "),
      },
      {
        id: "ahead",
        label: t("areas.ahead"),
        size: 130,
        cell: (row) => t("areas.ahead.days", { days: String(row.advanceDays) }),
      },
      {
        id: "price",
        label: t("areas.price"),
        size: 170,
        cell: (row) =>
          row.pricePerSlotCents
            ? t("reserve.price", {
                amount: formatEuros(locale, row.pricePerSlotCents),
                duration: formatDuration(row.slotMinutes!),
              })
            : t("reserve.free"),
      },
    ],
    [t, locale],
  );
  return (
    <DataTable
      {...rest}
      t={t}
      name="areas"
      caption={t("areas.title")}
      defaultSort=""
      columns={columns}
      open={(row) => row.id}
      rowName={(row) => row.name}
    />
  );
}

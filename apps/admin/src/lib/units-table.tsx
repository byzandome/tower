"use client";

import { formatDay, formatEuros, type UnitKind } from "@tower/zone/ui";
import { type Locale, translator } from "@tower/zone/translate";
import { useMemo } from "react";
import { type Column, DataTable, type TableProps } from "./data-table.tsx";
import { accountName, State } from "./table.tsx";

export interface UnitRow {
  id: string;
  name: string;
  kind: UnitKind;
  building: string;
  floor: string | null;
  state: "leased" | "vacant" | "sold" | null;
  person: string | null;
  rentCents: number | null;
  leasedFrom: string | null;
}

const LIGHTS = { leased: "lit", vacant: "dark", sold: "shut" } as const;

export function UnitsTable(
  props: TableProps<UnitRow> & { locale: Locale; /** May see the leases. */ leases: boolean },
) {
  const { locale, leases, ...rest } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const columns = useMemo<Column<UnitRow>[]>(
    () => [
      { id: "name", label: t("units.unit"), size: 110, sort: "name", cell: (row) => row.name },
      {
        id: "building",
        label: t("table.building"),
        size: 160,
        sort: "building",
        cell: (row) => row.building,
      },
      {
        id: "state",
        label: t("table.state"),
        size: 150,
        cell: (row) =>
          row.state && (
            <State light={LIGHTS[row.state]}>
              {row.leasedFrom
                ? t("units.state.upcoming", { day: formatDay(locale, row.leasedFrom) })
                : t(`units.state.${row.state}`)}
            </State>
          ),
      },
      ...(leases
        ? [
            {
              id: "rent",
              label: t("units.rent"),
              size: 140,
              sort: "rent",
              numeric: true,
              cell: (row: UnitRow) =>
                row.rentCents === null ? null : formatEuros(locale, row.rentCents),
            },
          ]
        : []),
      {
        id: "person",
        label: t("units.person"),
        size: 200,
        sort: "person",
        cell: (row) => accountName(row.person, row.building, row.name),
      },
      {
        id: "kind",
        label: t("units.kind"),
        size: 120,
        sort: "kind",
        cell: (row) => t(`units.kind.${row.kind}`),
      },
      { id: "floor", label: t("units.floor"), size: 110, cell: (row) => row.floor },
    ],
    [t, locale, leases],
  );
  return (
    <DataTable
      {...rest}
      t={t}
      name="units"
      caption={t("units.title")}
      defaultSort="building"
      columns={columns}
      open={(row) => row.id}
      rowName={(row) => `${row.name}, ${row.building}`}
    />
  );
}

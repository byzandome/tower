"use client";

import { formatEuros } from "@tower/zone/ui";
import { type Locale, translator } from "@tower/zone/translate";
import { useMemo } from "react";
import { type Column, DataTable, type TableProps } from "./data-table.tsx";
import type { Building, BuildingRow } from "./workplace.ts";

type Row = Building & { counts?: BuildingRow };

export function BuildingsTable(
  props: TableProps<Row> & { locale: Locale; /** May see the leases. */ leases: boolean },
) {
  const { locale, leases, ...rest } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const columns = useMemo<Column<Row>[]>(() => {
    const count = (id: "units" | "leased" | "vacant" | "sold"): Column<Row> => ({
      id,
      label: t(`buildings.${id}`),
      size: 120,
      numeric: true,
      cell: (row) => row.counts?.[id],
    });
    return [
      { id: "name", label: t("common.name"), size: 200, cell: (row) => row.name },
      {
        id: "type",
        label: t("buildings.type"),
        size: 140,
        cell: (row) => t(`buildings.type.${row.type}`),
      },
      count("units"),
      ...(leases ? [count("leased"), count("vacant")] : []),
      count("sold"),
      ...(leases
        ? [
            {
              id: "rent",
              label: t("units.rent"),
              size: 150,
              numeric: true,
              cell: (row: Row) => row.counts && formatEuros(locale, row.counts.rentCents),
            },
          ]
        : []),
    ];
  }, [t, locale, leases]);
  return (
    <DataTable
      {...rest}
      t={t}
      name="buildings"
      caption={t("buildings.title")}
      defaultSort=""
      columns={columns}
      rowHref={(row) => `${rest.path}/${row.id}`}
      rowName={(row) => row.name}
    />
  );
}

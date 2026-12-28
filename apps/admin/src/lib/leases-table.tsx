"use client";

import { formatDay, formatEuros } from "@tower/zone/ui";
import { type Locale, translator } from "@tower/zone/translate";
import { useMemo } from "react";
import { type Column, DataTable, type TableProps } from "./data-table.tsx";
import { accountName, State } from "./table.tsx";

export interface LeaseRow {
  id: string;
  unitId: string;
  unit: string;
  building: string;
  lessee: string;
  joined: boolean;
  state: "upcoming" | "in_force" | "ended";
  startsOn: string;
  endsOn: string | null;
  endedOn: string | null;
  rentCents: number;
}

export function LeasesTable(props: TableProps<LeaseRow> & { locale: Locale }) {
  const { locale, ...rest } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const columns = useMemo<Column<LeaseRow>[]>(
    () => [
      {
        id: "lessee",
        label: t("lease.lessee"),
        size: 160,
        sort: "lessee",
        cell: (row) => accountName(row.lessee, row.building, row.unit),
      },
      {
        id: "rent",
        label: t("units.rent"),
        size: 130,
        sort: "rent",
        numeric: true,
        cell: (row) => formatEuros(locale, row.rentCents),
      },
      {
        id: "ends",
        label: t("leases.ends"),
        size: 175,
        sort: "endsOn",
        cell: (row) =>
          row.endedOn
            ? formatDay(locale, row.endedOn)
            : row.endsOn && t("leases.ends.renews", { day: formatDay(locale, row.endsOn) }),
      },
      {
        id: "state",
        label: t("table.state"),
        size: 125,
        cell: (row) => (
          <State light={row.state === "in_force" ? "lit" : "dark"}>
            {t(`lease.state.${row.state}`)}
          </State>
        ),
      },
      { id: "unit", label: t("units.unit"), size: 110, cell: (row) => row.unit },
      {
        id: "building",
        label: t("table.building"),
        size: 150,
        sort: "building",
        cell: (row) => row.building,
      },
      {
        id: "starts",
        label: t("lease.starts_on"),
        size: 125,
        sort: "startsOn",
        cell: (row) => formatDay(locale, row.startsOn),
      },
      {
        id: "invitation",
        label: t("leases.invitation"),
        size: 125,
        cell: (row) => t(row.joined ? "leases.invitation.accepted" : "leases.invitation.pending"),
      },
    ],
    [t, locale],
  );
  return (
    <DataTable
      {...rest}
      t={t}
      name="leases"
      caption={t("leases.title")}
      defaultSort="building"
      columns={columns}
      open={(row) => row.unitId}
      rowName={(row) => row.lessee}
    />
  );
}

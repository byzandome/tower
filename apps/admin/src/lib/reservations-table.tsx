"use client";

import { formatEuros, formatTime } from "@tower/zone/ui";
import { type Locale, translator } from "@tower/zone/translate";
import { useMemo } from "react";
import type { RESERVATION_STATES } from "./areas.ts";
import { type Column, DataTable, type TableProps } from "./data-table.tsx";
import { State } from "./table.tsx";

export interface ReservationRow {
  id: string;
  service: string;
  resource: string;
  building: string;
  timeZone: string;
  person: string;
  account: string;
  seats: number;
  startsAt: string;
  endsAt: string;
  state: (typeof RESERVATION_STATES)[number];
  costCents: number;
}

export function ReservationsTable(
  props: TableProps<ReservationRow> & { locale: Locale; defaultSort: string },
) {
  const { locale, ...rest } = props;
  const t = useMemo(() => translator(locale), [locale]);
  const columns = useMemo<Column<ReservationRow>[]>(() => {
    const when = ({ startsAt, endsAt, timeZone }: ReservationRow) => {
      const day = new Intl.DateTimeFormat(locale, {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone,
      }).format(new Date(startsAt));
      return `${day}, ${formatTime(locale, timeZone, startsAt)} – ${formatTime(locale, timeZone, endsAt)}`;
    };
    return [
      { id: "when", label: t("bookings.when"), size: 215, sort: "startsAt", cell: when },
      {
        id: "service",
        label: t("bookings.area"),
        size: 170,
        sort: "service",
        cell: (row) => row.service,
      },
      {
        id: "person",
        label: t("bookings.person"),
        size: 160,
        sort: "person",
        cell: (row) => row.person,
      },
      {
        id: "state",
        label: t("table.state"),
        size: 120,
        cell: (row) => (
          <State light={row.state === "upcoming" ? "lit" : row.state === "past" ? "dark" : "shut"}>
            {t(`bookings.state.${row.state}`)}
          </State>
        ),
      },
      {
        id: "building",
        label: t("table.building"),
        size: 150,
        sort: "building",
        cell: (row) => row.building,
      },
      {
        id: "seats",
        label: t("bookings.people"),
        size: 100,
        numeric: true,
        cell: (row) => row.seats,
      },
      {
        id: "cost",
        label: t("bookings.cost"),
        size: 110,
        sort: "cost",
        numeric: true,
        cell: (row) => formatEuros(locale, row.costCents),
      },
      { id: "account", label: t("bookings.account"), size: 220, cell: (row) => row.account },
      {
        id: "space",
        label: t("bookings.space"),
        size: 150,
        hidden: true,
        cell: (row) => row.resource,
      },
    ];
  }, [t, locale]);
  return (
    <DataTable
      {...rest}
      t={t}
      name="reservations"
      caption={t("reservations.title")}
      columns={columns}
      open={(row) => row.id}
      rowName={(row) => `${row.service}, ${row.person}`}
    />
  );
}

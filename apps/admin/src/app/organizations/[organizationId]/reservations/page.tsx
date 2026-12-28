import {
  ApiForm,
  Disclosure,
  Facts,
  Field,
  formatEuros,
  formatWhen,
  formMessages,
  Select,
  styles,
} from "@tower/zone/ui";
import type { ReactNode } from "react";
import admin from "../../../../lib/admin.module.css";
import { type Area, RESERVATION_STATES } from "../../../../lib/areas.ts";
import { Filters } from "../../../../lib/filters.tsx";
import { omit, readQuery, withQuery } from "../../../../lib/query.ts";
import { type ReservationRow, ReservationsTable } from "../../../../lib/reservations-table.tsx";
import { SidePanel } from "../../../../lib/side-panel.tsx";
import { type Found, PageHead, Results } from "../../../../lib/table.tsx";
import { type Building, workplace } from "../../../../lib/workplace.ts";

type Props = {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FILTERS = ["q", "buildingId", "serviceId", "state", "from", "to"];

export default async function Reservations({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await readQuery(searchParams, [...FILTERS, "sort", "open"]);
  const place = await workplace(organizationId, "/reservations");
  const { can, read, locale, t } = place;
  const path = `/organizations/${organizationId}/reservations`;
  // What comes next matters most, from the closest; what is over, from the latest.
  const defaultSort = query.state === "upcoming" ? "startsAt" : "-startsAt";
  const asked = withQuery(
    "/portfolio/reservations",
    { sort: defaultSort, ...omit(query, "open") },
    {},
  );
  const [found, buildings, services] = await Promise.all([
    read<Found<ReservationRow> & { totals: { costCents: number } }>(asked),
    can("buildings.view") ? read<Building[]>("/buildings") : [],
    can("catalog.view") ? read<Area[]>("/services") : [],
  ]);
  const filtered = FILTERS.some((name) => query[name]);
  const cleared = omit(query, ...FILTERS);
  const all = { value: "", label: t("table.all") };
  const named = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name });
  return (
    <div className={query.open ? admin.split : undefined}>
      <div className={admin.page}>
        <PageHead title={t("reservations.title")} />
        <Filters path={path} keep={cleared} values={query}>
          <Field label={t("table.search")} name="q" type="search" defaultValue={query.q} />
          <Select
            label={t("table.state")}
            name="state"
            defaultValue={query.state}
            options={[
              all,
              ...RESERVATION_STATES.map((value) => ({
                value,
                label: t(`bookings.state.${value}`),
              })),
            ]}
          />
          <Select
            label={t("bookings.area")}
            name="serviceId"
            defaultValue={query.serviceId}
            options={[
              all,
              ...services
                .filter(({ reservable }) => reservable)
                .map((service) => {
                  const building = buildings.find(({ id }) => id === service.buildingId);
                  return named({
                    id: service.id,
                    name:
                      building && buildings.length > 1
                        ? `${service.name}, ${building.name}`
                        : service.name,
                  });
                }),
            ]}
          />
          <Select
            label={t("table.building")}
            name="buildingId"
            defaultValue={query.buildingId}
            options={[all, ...buildings.map(named)]}
          />
          <Field label={t("table.from")} name="from" type="date" defaultValue={query.from} />
          <Field label={t("table.to")} name="to" type="date" defaultValue={query.to} />
        </Filters>
        <ReservationsTable
          locale={locale}
          defaultSort={defaultSort}
          path={path}
          query={query}
          source={`/organizations/${organizationId}${asked}`}
          found={found}
          filtered={filtered}
          summary={
            <Results
              t={t}
              total={found.total}
              facts={
                found.totals.costCents > 0
                  ? [
                      t("bookings.total", {
                        amount: formatEuros(locale, found.totals.costCents),
                      }),
                    ]
                  : undefined
              }
              clear={filtered ? withQuery(path, cleared, {}) : undefined}
            />
          }
        />
      </div>
      {query.open && (
        <SidePanel
          key={query.open}
          title={t("reservations.title")}
          close={{ href: withQuery(path, query, { open: undefined }), label: t("table.close") }}
        >
          <Open place={place} id={query.open} />
        </SidePanel>
      )}
    </div>
  );
}

interface Reservation {
  id: string;
  startsAt: string;
  endsAt: string;
  seats: number;
  status: "confirmed" | "cancelled";
  costCents: number;
  refundedCents: number | null;
  fields: Record<string, string | number | boolean>;
  service: {
    name: string;
    building: { name: string; timeZone: string };
    customFields: { key: string; label: string }[];
  };
  resource: { name: string };
  person: { name: string; email: string };
  clientAccount: { name: string };
  cancellable: boolean;
  refundCents: number | null;
}

async function Open(props: { place: Awaited<ReturnType<typeof workplace>>; id: string }) {
  const { organization, can, find, locale, t } = props.place;
  const found = await find<Reservation>(`/reservations/${encodeURIComponent(props.id)}`);
  if (!found) return <p>{t("table.gone")}</p>;
  const { service, resource, person, seats, costCents, refundedCents } = found;
  const answers = service.customFields
    .filter(({ key }) => found.fields[key] !== undefined && found.fields[key] !== false)
    .map(({ key, label }): [string, ReactNode] => {
      const value = found.fields[key];
      return [label, value === true ? t("reserve.yes") : String(value)];
    });
  return (
    <>
      <div>
        <h2 className={admin.panelTitle}>{service.name}</h2>
        <p>{formatWhen(t, locale, service.building.timeZone, found.startsAt, found.endsAt)}</p>
        {found.status === "cancelled" && (
          <p className={styles.soft}>{t("bookings.state.cancelled")}</p>
        )}
      </div>
      <Facts
        items={[
          [t("bookings.person"), person.name],
          [
            t("common.email"),
            <a key="email" href={`mailto:${person.email}`}>
              {person.email}
            </a>,
          ],
          [t("bookings.account"), found.clientAccount.name],
          [t("table.building"), service.building.name],
          ...(resource.name === service.name
            ? []
            : [[t("bookings.space"), resource.name] as [string, string]]),
          [t("bookings.people"), String(seats)],
          [t("bookings.cost"), formatEuros(locale, costCents - (refundedCents ?? 0))],
          ...answers,
        ]}
      />
      {found.cancellable && can("reservations.manage") && (
        <Disclosure label={t("reservations.cancel")}>
          <ApiForm
            method="POST"
            action={`/organizations/${organization.id}/reservations/${found.id}/cancel`}
            body={{}}
            submit={t("reservations.cancel.submit")}
            messages={formMessages(t, "reservations.cancel.conflict")}
          >
            <p className={styles.soft}>
              {t("reservations.cancel.explain")}{" "}
              {t("bookings.cancel.explain", { person: person.name })}{" "}
              {costCents > 0 &&
                t("reservations.cancel.refund", {
                  cost: formatEuros(locale, costCents),
                  refund: formatEuros(locale, found.refundCents ?? 0),
                })}
            </p>
          </ApiForm>
        </Disclosure>
      )}
    </>
  );
}

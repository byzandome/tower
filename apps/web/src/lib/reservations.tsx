import type { Locale } from "@tower/zone";
import {
  ApiForm,
  Disclosure,
  formatDuration,
  formatEuros,
  formatWhen,
  formMessages,
  styles,
  type T,
} from "@tower/zone/ui";
import own from "./reservations.module.css";

export interface ReservableService {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  building: { id: string; name: string; timeZone: string };
  booking: {
    slotMinutes: number;
    minSlots: number;
    maxSlots: number;
    pricePerSlotCents: number;
  };
  resources: { id: string; name: string; capacity: number }[];
  cancellationPolicy: { hoursBefore: number; refundPercent: number }[];
  customFields: {
    key: string;
    label: string;
    type: "text" | "number" | "boolean" | "select";
    required: boolean;
    options: string[] | null;
  }[];
  clientAccounts: { id: string; name: string }[];
}

/** Days are those of the Building, `YYYY-MM-DD`, and `startsAt` and `endsAt` are instants. */
export interface Availability {
  day: string;
  firstDay: string;
  lastDay: string;
  open: { opensAt: string; closesAt: string } | null;
  resources: {
    id: string;
    name: string;
    capacity: number;
    /** Without any end, somebody has it. */
    starts: { startsAt: string; ends: { endsAt: string; seatsLeft: number }[] }[];
  }[];
}

export interface Reservation {
  id: string;
  organizationId: string;
  startsAt: string;
  endsAt: string;
  seats: number;
  status: "confirmed" | "cancelled";
  costCents: number;
  service: { id: string; name: string; building: { name: string; timeZone: string } };
  resource: { name: string };
  cancellable: boolean;
  refundCents: number | null;
}

export const isAhead = (reservation: Reservation, now = new Date()) =>
  reservation.status === "confirmed" && new Date(reservation.endsAt) > now;

/** How long it can be reserved, for how many people and at what price, in short sentences. */
export function rulesText(t: T, locale: Locale, { booking, resources }: ReservableService) {
  const { slotMinutes, minSlots, maxSlots, pricePerSlotCents } = booking;
  const seats = Math.max(...resources.map(({ capacity }) => capacity));
  return [
    minSlots === maxSlots
      ? t("reserve.lasts", { duration: formatDuration(minSlots * slotMinutes) })
      : t("reserve.lasts.range", {
          min: formatDuration(minSlots * slotMinutes),
          max: formatDuration(maxSlots * slotMinutes),
        }),
    seats > 1 ? t("reserve.shared", { seats: String(seats) }) : t("reserve.whole"),
    pricePerSlotCents > 0
      ? t("reserve.price", {
          amount: formatEuros(locale, pricePerSlotCents),
          duration: formatDuration(slotMinutes),
        })
      : t("reserve.free"),
  ];
}

export function ReservationItem(props: { t: T; locale: Locale; reservation: Reservation }) {
  const { t, locale, reservation } = props;
  const { service, resource, startsAt, endsAt, seats, costCents, refundCents } = reservation;
  const { name, timeZone } = service.building;
  const cancelled = reservation.status === "cancelled";
  return (
    <li className={own.reservation}>
      <div>
        <strong className={cancelled ? own.gone : undefined}>{service.name}</strong>
        <br />
        {formatWhen(t, locale, timeZone, startsAt, endsAt)}
        <br />
        <span className={styles.soft}>
          {[
            resource.name !== service.name && resource.name,
            name,
            seats > 1 && t("reservations.seats", { seats: String(seats) }),
            !cancelled && costCents > 0 && formatEuros(locale, costCents),
            cancelled && t("reservations.cancelled"),
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </div>
      {reservation.cancellable && (
        <Disclosure label={t("reservations.cancel")}>
          <ApiForm
            method="POST"
            action={`/organizations/${reservation.organizationId}/reservations/${reservation.id}/cancel`}
            body={{}}
            submit={t("reservations.cancel.submit")}
            messages={formMessages(t, "reservations.cancel.conflict")}
          >
            <p className={styles.soft}>
              {t("reservations.cancel.explain")}{" "}
              {costCents > 0 &&
                t("reservations.cancel.refund", {
                  cost: formatEuros(locale, costCents),
                  refund: formatEuros(locale, refundCents ?? 0),
                })}
            </p>
          </ApiForm>
        </Disclosure>
      )}
    </li>
  );
}

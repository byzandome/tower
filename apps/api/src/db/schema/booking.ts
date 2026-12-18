import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { resources, services } from "./catalog.ts";
import { organizations } from "./organizations.ts";
import { clientAccounts } from "./structure.ts";

export const RESERVATION_STATUSES = ["confirmed", "cancelled"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export const reservationStatus = pgEnum("reservation_status", RESERVATION_STATUSES);

/**
 * A Member's claim on a Resource for a time slot (ADR 0007). Exclusive Resources cannot overlap:
 * an EXCLUDE constraint (see the migration) rejects it in PostgreSQL itself, buffer included.
 * Shared Resources count seats inside a transaction that locks the Resource.
 */
export const reservations = pgTable(
  "reservations",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    serviceId: uuid().notNull(),
    resourceId: uuid().notNull(),
    clientAccountId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    /** endsAt plus the Service's buffer: the Resource is not free before this. */
    blockedUntil: timestamp({ withTimezone: true }).notNull(),
    seats: integer().notNull().default(1),
    /** Whether the Resource was exclusive when booked; only these are covered by the EXCLUDE. */
    exclusive: boolean().notNull(),
    status: reservationStatus().notNull().default("confirmed"),
    /** Credits the Reservation costs. Moving them in a Wallet comes with the credits module. */
    creditsCost: integer().notNull(),
    creditsRefunded: integer(),
    fields: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    startReminderSentAt: timestamp({ withTimezone: true }),
    endReminderSentAt: timestamp({ withTimezone: true }),
    checkedInAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "reservations_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    foreignKey({
      name: "reservations_resource_fk",
      columns: [t.resourceId, t.organizationId],
      foreignColumns: [resources.id, resources.organizationId],
    }),
    foreignKey({
      name: "reservations_account_fk",
      columns: [t.clientAccountId, t.organizationId],
      foreignColumns: [clientAccounts.id, clientAccounts.organizationId],
    }),
    check(
      "reservations_time_order",
      sql`${t.startsAt} < ${t.endsAt} and ${t.endsAt} <= ${t.blockedUntil}`,
    ),
    check("reservations_seats", sql`${t.seats} >= 1`),
    index().on(t.resourceId, t.startsAt),
    index().on(t.personId, t.startsAt),
    index().on(t.organizationId, t.startsAt),
  ],
);

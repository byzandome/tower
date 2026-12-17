import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations.ts";
import { buildings } from "./structure.ts";

/**
 * A Service is reservable, requestable, or both (ADR 0009). Child tables carry organization_id
 * and reference their parent with a composite key, so nothing can cross Organizations.
 */
export const services = pgTable(
  "services",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    buildingId: uuid().notNull(),
    name: text().notNull(),
    description: text(),
    reservable: boolean().notNull().default(false),
    requestable: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    // Booking rules; required when the Service is reservable.
    slotMinutes: integer(),
    creditsPerSlot: integer(),
    minSlots: integer(),
    maxSlots: integer(),
    /** Furthest ahead a Reservation may start, in days. */
    advanceDays: integer(),
    /** Closest to now a Reservation may start, in minutes. */
    leadMinutes: integer(),
    /** Free time kept after each Reservation of the same Resource. */
    bufferMinutes: integer(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "services_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    unique().on(t.buildingId, t.name),
    check("services_has_a_kind", sql`${t.reservable} or ${t.requestable}`),
    check(
      "services_booking_rules",
      sql`not ${t.reservable} or (
        ${t.slotMinutes} > 0 and ${t.creditsPerSlot} >= 0 and ${t.minSlots} >= 1
        and ${t.maxSlots} >= ${t.minSlots} and ${t.advanceDays} >= 0
        and ${t.leadMinutes} >= 0 and ${t.bufferMinutes} >= 0
      )`,
    ),
  ],
);

/** A concrete bookable unit. Exclusive Resources (capacity 1) are protected by the overlap guard. */
export const resources = pgTable(
  "resources",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    serviceId: uuid().notNull(),
    name: text().notNull(),
    /** Seats. 1 means exclusive; more means shared capacity counted per slot. */
    capacity: integer().notNull().default(1),
    active: boolean().notNull().default(true),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "resources_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    unique().on(t.serviceId, t.name),
    check("resources_capacity", sql`${t.capacity} >= 1`),
  ],
);

/** How many Credits return when a Reservation is cancelled at least `hoursBefore` hours ahead. */
export const cancellationTiers = pgTable(
  "cancellation_tiers",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    serviceId: uuid().notNull(),
    hoursBefore: integer().notNull(),
    refundPercent: smallint().notNull(),
  },
  (t) => [
    foreignKey({
      name: "cancellation_tiers_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    unique().on(t.serviceId, t.hoursBefore),
    check(
      "cancellation_tiers_range",
      sql`${t.hoursBefore} >= 0 and ${t.refundPercent} between 0 and 100`,
    ),
  ],
);

export const CUSTOM_FIELD_TYPES = ["text", "number", "boolean", "select"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];
export const customFieldType = pgEnum("custom_field_type", CUSTOM_FIELD_TYPES);

/** Extra data a Service asks for when someone reserves or requests it (a licence plate, say). */
export const serviceCustomFields = pgTable(
  "service_custom_fields",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    serviceId: uuid().notNull(),
    key: text().notNull(),
    label: text().notNull(),
    type: customFieldType().notNull(),
    required: boolean().notNull().default(false),
    options: text().array(),
    position: integer().notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "service_custom_fields_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    unique().on(t.serviceId, t.key),
    check(
      "service_custom_fields_select_options",
      sql`${t.type} <> 'select' or coalesce(array_length(${t.options}, 1), 0) > 0`,
    ),
  ],
);

/** An orderable thing inside a requestable Service. */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    serviceId: uuid().notNull(),
    name: text().notNull(),
    description: text(),
    priceCredits: integer().notNull(),
    /** Null means unlimited. Otherwise the stock the item returns to at each daily reset. */
    dailyStock: integer(),
    stockRemaining: integer(),
    /** The Building's local day of the last reset. */
    lastResetOn: date({ mode: "string" }),
    active: boolean().notNull().default(true),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "catalog_items_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    unique().on(t.serviceId, t.name),
    check("catalog_items_price", sql`${t.priceCredits} >= 0`),
    check(
      "catalog_items_stock",
      sql`(${t.dailyStock} is null and ${t.stockRemaining} is null)
        or (${t.dailyStock} >= 0 and ${t.stockRemaining} between 0 and ${t.dailyStock})`,
    ),
  ],
);

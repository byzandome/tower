import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations.ts";

export const BUILDING_TYPES = ["office", "residential"] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];
export const buildingType = pgEnum("building_type", BUILDING_TYPES);

/**
 * Every child table carries organization_id and references its parent with a composite key,
 * so a row can never point at a parent of another Organization (ADR 0003).
 */
export const buildings = pgTable(
  "buildings",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    name: text().notNull(),
    type: buildingType().notNull(),
    /** IANA name; schedules and resets run in this zone. */
    timeZone: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.id, t.organizationId), unique().on(t.organizationId, t.name)],
);

export const floors = pgTable(
  "floors",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    buildingId: uuid().notNull(),
    name: text().notNull(),
    /** Position in the building: 0 is the ground floor, negative is underground. */
    level: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "floors_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    unique().on(t.buildingId, t.level),
  ],
);

/** One row per open weekday; a missing weekday means closed all day. */
export const buildingOpeningHours = pgTable(
  "building_opening_hours",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    buildingId: uuid().notNull(),
    /** 0 is Sunday, 6 is Saturday. */
    weekday: smallint().notNull(),
    opensAt: time().notNull(),
    closesAt: time().notNull(),
  },
  (t) => [
    foreignKey({
      name: "building_opening_hours_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
    unique().on(t.buildingId, t.weekday),
    check("weekday_range", sql`${t.weekday} between 0 and 6`),
    check("opens_before_closes", sql`${t.opensAt} < ${t.closesAt}`),
  ],
);

/** A date on which the building is closed, in the building's time zone. */
export const buildingClosures = pgTable(
  "building_closures",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    buildingId: uuid().notNull(),
    day: date({ mode: "string" }).notNull(),
    reason: text(),
  },
  (t) => [
    foreignKey({
      name: "building_closures_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
    unique().on(t.buildingId, t.day),
  ],
);

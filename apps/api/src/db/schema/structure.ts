import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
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

export const CLIENT_ACCOUNT_KINDS = ["company", "residential_unit"] as const;
export type ClientAccountKind = (typeof CLIENT_ACCOUNT_KINDS)[number];
export const clientAccountKind = pgEnum("client_account_kind", CLIENT_ACCOUNT_KINDS);

/** The company or residential unit that consumes services; Members belong to it. */
export const clientAccounts = pgTable(
  "client_accounts",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    name: text().notNull(),
    kind: clientAccountKind().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.id, t.organizationId), unique().on(t.organizationId, t.name)],
);

/** Which Buildings a Client Account consumes services in. */
export const clientAccountBuildings = pgTable(
  "client_account_buildings",
  {
    organizationId: uuid().notNull(),
    clientAccountId: uuid().notNull(),
    buildingId: uuid().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.clientAccountId, t.buildingId] }),
    foreignKey({
      name: "client_account_buildings_account_fk",
      columns: [t.clientAccountId, t.organizationId],
      foreignColumns: [clientAccounts.id, clientAccounts.organizationId],
    }),
    foreignKey({
      name: "client_account_buildings_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
  ],
);

export const MEMBER_ROLES = ["owner", "member"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
export const memberRole = pgEnum("member_role", MEMBER_ROLES);

/** A Person inside a Client Account. At most one of them is the Account Owner. */
export const clientAccountMembers = pgTable(
  "client_account_members",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    clientAccountId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    role: memberRole().notNull().default("member"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "client_account_members_account_fk",
      columns: [t.clientAccountId, t.organizationId],
      foreignColumns: [clientAccounts.id, clientAccounts.organizationId],
    }),
    unique().on(t.clientAccountId, t.personId),
    uniqueIndex("client_account_members_one_owner")
      .on(t.clientAccountId)
      .where(sql`${t.role} = 'owner'`),
    index().on(t.personId),
  ],
);

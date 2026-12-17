import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { organizations } from "./organizations.ts";
import { buildings, clientAccounts } from "./structure.ts";

/** A named set of permissions inside one Organization. Keys come from the code catalog. */
export const roles = pgTable(
  "roles",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text().notNull(),
    permissions: text().array().notNull(),
    isBase: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.organizationId, t.name)],
);

/** A Person's relationship with an Organization, through one Role. */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    roleId: uuid()
      .notNull()
      .references(() => roles.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.organizationId, t.personId), index().on(t.personId)],
);

/** A single-use offer to join an Organization. Only the hash of the token is stored. */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text().notNull(),
    /** Set when the Invitation joins the Organization; empty when it joins a Client Account. */
    roleId: uuid().references(() => roles.id),
    /** Set when the Invitation joins a Client Account as a Member. */
    clientAccountId: uuid(),
    tokenHash: text().notNull().unique(),
    invitedBy: uuid().references(() => people.id, { onDelete: "set null" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.organizationId, t.email),
    foreignKey({
      name: "invitations_client_account_fk",
      columns: [t.clientAccountId, t.organizationId],
      foreignColumns: [clientAccounts.id, clientAccounts.organizationId],
    }),
    check("invitations_one_target", sql`(${t.roleId} is null) <> (${t.clientAccountId} is null)`),
  ],
);

export const ACCESS_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];
export const accessRequestStatus = pgEnum("access_request_status", ACCESS_REQUEST_STATUSES);

/** Someone without a login asking to join a Building's Client Account. An administrator decides. */
export const accessRequests = pgTable(
  "access_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    buildingId: uuid().notNull(),
    name: text().notNull(),
    email: text().notNull(),
    message: text(),
    status: accessRequestStatus().notNull().default("pending"),
    decidedBy: uuid().references(() => people.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "access_requests_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
    // One open request per person and Building keeps repeated submissions from piling up.
    uniqueIndex("access_requests_one_pending")
      .on(t.buildingId, t.email)
      .where(sql`${t.status} = 'pending'`),
    index().on(t.organizationId, t.status),
  ],
);

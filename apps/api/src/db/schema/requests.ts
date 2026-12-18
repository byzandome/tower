import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { catalogItems, services } from "./catalog.ts";
import { organizations } from "./organizations.ts";
import { clientAccounts } from "./structure.ts";

/**
 * The steps a Request of a Service walks through, in order (ADR 0009). The first is where a
 * Request starts and the last is where it counts as delivered. A Service with none uses the
 * default: Requested, Accepted, Delivered.
 */
export const requestStates = pgTable(
  "request_states",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    serviceId: uuid().notNull(),
    position: integer().notNull(),
    name: text().notNull(),
  },
  (t) => [
    foreignKey({
      name: "request_states_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    unique().on(t.serviceId, t.position),
    check("request_states_position", sql`${t.position} >= 0`),
  ],
);

/** The Staff who work the queue of a Service: its Fulfillment Team. */
export const fulfillmentTeamMembers = pgTable(
  "fulfillment_team_members",
  {
    organizationId: uuid().notNull(),
    serviceId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.serviceId, t.personId] }),
    foreignKey({
      name: "fulfillment_team_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
  ],
);

export const REQUEST_STATUSES = ["open", "delivered", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const requestStatus = pgEnum("request_status", REQUEST_STATUSES);

export const serviceRequests = pgTable(
  "service_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    serviceId: uuid().notNull(),
    clientAccountId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    stateId: uuid().notNull(),
    status: requestStatus().notNull().default("open"),
    note: text(),
    fields: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    creditsCost: integer().notNull(),
    creditsRefunded: integer(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "service_requests_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    foreignKey({
      name: "service_requests_account_fk",
      columns: [t.clientAccountId, t.organizationId],
      foreignColumns: [clientAccounts.id, clientAccounts.organizationId],
    }),
    foreignKey({
      name: "service_requests_state_fk",
      columns: [t.stateId, t.organizationId],
      foreignColumns: [requestStates.id, requestStates.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    check("service_requests_cost", sql`${t.creditsCost} >= 0`),
    index().on(t.serviceId, t.status, t.createdAt),
    index().on(t.personId, t.createdAt),
  ],
);

/** What a Request asks for. The price is copied so later price changes do not rewrite history. */
export const requestItems = pgTable(
  "request_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    requestId: uuid().notNull(),
    catalogItemId: uuid().notNull(),
    name: text().notNull(),
    quantity: integer().notNull(),
    unitCredits: integer().notNull(),
  },
  (t) => [
    foreignKey({
      name: "request_items_request_fk",
      columns: [t.requestId, t.organizationId],
      foreignColumns: [serviceRequests.id, serviceRequests.organizationId],
    }),
    foreignKey({
      name: "request_items_item_fk",
      columns: [t.catalogItemId, t.organizationId],
      foreignColumns: [catalogItems.id, catalogItems.organizationId],
    }),
    unique().on(t.requestId, t.catalogItemId),
    check("request_items_quantity", sql`${t.quantity} >= 1 and ${t.unitCredits} >= 0`),
  ],
);

/** Every step a Request went through, and who moved it. */
export const requestEvents = pgTable(
  "request_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    requestId: uuid().notNull(),
    /** The state entered, or null when the Request was cancelled. */
    stateId: uuid(),
    status: requestStatus().notNull(),
    actorId: uuid().references(() => people.id),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "request_events_request_fk",
      columns: [t.requestId, t.organizationId],
      foreignColumns: [serviceRequests.id, serviceRequests.organizationId],
    }),
    index().on(t.requestId, t.occurredAt),
  ],
);

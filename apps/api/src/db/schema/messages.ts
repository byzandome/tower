import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { organizations } from "./organizations.ts";

/**
 * Everything Tower sends to a Person: an email, a push, an inbox item. One row names the message
 * (`id`), what it is (`kind`) and the critical data to act on it. It never holds the address, the
 * rendered text or a token, so it can be kept and shown to support without exposing anyone.
 */
export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().references(() => organizations.id),
    /** Null when the recipient has no account (an invitee) or the Person was erased. */
    personId: uuid().references(() => people.id, { onDelete: "set null" }),
    kind: text().notNull(),
    /** The language it was written in. */
    locale: text().notNull(),
    data: jsonb().$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.organizationId, t.createdAt), index().on(t.personId)],
);

export const MESSAGE_CHANNELS = ["email", "push", "inbox"] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];
export const messageChannel = pgEnum("message_channel", MESSAGE_CHANNELS);

export const DELIVERY_STATUSES = ["sent", "failed", "skipped"] as const;
export const deliveryStatus = pgEnum("delivery_status", DELIVERY_STATUSES);

/** What happened on each channel: `skipped` when the person has opted out or has no device. */
export const messageDeliveries = pgTable(
  "message_deliveries",
  {
    id: uuid().primaryKey().defaultRandom(),
    messageId: uuid()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    channel: messageChannel().notNull(),
    status: deliveryStatus().notNull(),
    error: text(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.messageId)],
);

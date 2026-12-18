import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { organizations } from "./organizations.ts";
import { buildings } from "./structure.ts";

/** An announcement from the Organization. Without a Building it goes to all of them. */
export const newsPosts = pgTable(
  "news_posts",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    buildingId: uuid(),
    title: text().notNull(),
    body: text().notNull(),
    pinned: boolean().notNull().default(false),
    /** Null while it is a draft. */
    publishedAt: timestamp({ withTimezone: true }),
    archivedAt: timestamp({ withTimezone: true }),
    createdBy: uuid().references(() => people.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "news_posts_building_fk",
      columns: [t.buildingId, t.organizationId],
      foreignColumns: [buildings.id, buildings.organizationId],
    }),
    index().on(t.organizationId, t.publishedAt),
  ],
);

/**
 * What a Person finds in their inbox. Its id is the id of the Message it came from. It holds the
 * kind and the critical data only; the text is written when it is read, in the reader's language.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** A stable code the clients map to an icon and a screen: `request.advanced`, `news.published`. */
    kind: text().notNull(),
    data: jsonb().$type<Record<string, string>>().notNull().default({}),
    readAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.personId, t.createdAt)],
);

export const PUSH_PLATFORMS = ["ios", "android"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];
export const pushPlatform = pgEnum("push_platform", PUSH_PLATFORMS);

/** A phone that can receive push. A token belongs to one Person at a time. */
export const pushDevices = pgTable(
  "push_devices",
  {
    id: uuid().primaryKey().defaultRandom(),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    platform: pushPlatform().notNull(),
    token: text().notNull(),
    /** The language the app shows on that phone, so a push reads like the screen. */
    locale: text().notNull().default("en"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.token), index().on(t.personId)],
);

/** Which channels a Person wants besides the inbox. Push is on by default, email is opt-in. */
export const notificationPreferences = pgTable("notification_preferences", {
  personId: uuid()
    .primaryKey()
    .references(() => people.id, { onDelete: "cascade" }),
  push: boolean().notNull().default(true),
  email: boolean().notNull().default(false),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .default(sql`now()`),
});

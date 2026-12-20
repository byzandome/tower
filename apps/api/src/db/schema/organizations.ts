import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const organizations = pgTable("organizations", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  /** Language for people without an account yet, such as the invitee of an Invitation. */
  defaultLocale: text().notNull().default("en"),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

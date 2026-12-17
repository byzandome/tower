import {
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { organizations } from "./organizations.ts";

/**
 * One row per published version of an Organization's Privacy Notice. Immutable: a database
 * trigger rejects UPDATE, DELETE and TRUNCATE, so what a Person accepted can always be shown.
 */
export const privacyNotices = pgTable(
  "privacy_notices",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    version: integer().notNull(),
    content: text().notNull(),
    publishedBy: uuid().references(() => people.id),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.organizationId, t.version), unique().on(t.id, t.organizationId)],
);

/** A Person's acceptance of one Privacy Notice version. Immutable, like the notice itself. */
export const consents = pgTable(
  "consents",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    privacyNoticeId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    acceptedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "consents_notice_fk",
      columns: [t.privacyNoticeId, t.organizationId],
      foreignColumns: [privacyNotices.id, privacyNotices.organizationId],
    }),
    unique().on(t.privacyNoticeId, t.personId),
    index().on(t.personId),
  ],
);

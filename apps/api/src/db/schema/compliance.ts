import {
  foreignKey,
  index,
  integer,
  pgEnum,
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

export const DATA_SUBJECT_REQUEST_TYPES = [
  "access",
  "export",
  "correction",
  "deletion",
  "objection",
] as const;
export type DataSubjectRequestType = (typeof DATA_SUBJECT_REQUEST_TYPES)[number];
export const dataSubjectRequestType = pgEnum(
  "data_subject_request_type",
  DATA_SUBJECT_REQUEST_TYPES,
);

export const DATA_SUBJECT_REQUEST_STATUSES = ["pending", "completed", "rejected"] as const;
export type DataSubjectRequestStatus = (typeof DATA_SUBJECT_REQUEST_STATUSES)[number];
export const dataSubjectRequestStatus = pgEnum(
  "data_subject_request_status",
  DATA_SUBJECT_REQUEST_STATUSES,
);

/** A Person's demand about their personal data held by one Organization (ARCO, GDPR rights). */
export const dataSubjectRequests = pgTable(
  "data_subject_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    type: dataSubjectRequestType().notNull(),
    status: dataSubjectRequestStatus().notNull().default("pending"),
    /** What the Person wants corrected or objects to. Free text written by them. */
    details: text(),
    /** The administrator's explanation, shown to the Person. */
    resolutionNote: text(),
    resolvedBy: uuid().references(() => people.id),
    resolvedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.organizationId, t.status), index().on(t.personId)],
);

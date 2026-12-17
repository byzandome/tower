import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { organizations } from "./organizations.ts";

export const AUDIT_ACTOR_KINDS = ["person", "platform", "system", "anonymous"] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

/**
 * Immutable: a database trigger rejects UPDATE, DELETE and TRUNCATE (see the migration).
 * Entries hold references, not personal data, so a Person can be anonymised without touching them.
 */
export const auditRecords = pgTable(
  "audit_records",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Null for platform-level actions that precede any Organization. */
    organizationId: uuid().references(() => organizations.id),
    actorKind: text().$type<AuditActorKind>().notNull(),
    actorPersonId: uuid().references(() => people.id),
    action: text().notNull(),
    subjectType: text().notNull(),
    subjectId: uuid().notNull(),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.organizationId, t.occurredAt)],
);

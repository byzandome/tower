import { sql } from "drizzle-orm";
import { check, integer, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.ts";

/**
 * How long an Organization keeps personal data (ADR 0012). Every period has a default, so a
 * missing row means the defaults. Audit Records are kept until `auditMonths` passes, or forever
 * when it is null, and never for less than a year.
 */
export const retentionPolicies = pgTable(
  "retention_policies",
  {
    organizationId: uuid()
      .primaryKey()
      .references(() => organizations.id),
    notificationsDays: integer().notNull().default(180),
    accessRequestsDays: integer().notNull().default(365),
    invitationsDays: integer().notNull().default(90),
    /** Days the log of sent messages (kind and data, never text) is kept. */
    messagesDays: integer().notNull().default(180),
    /** After this, the free-form details of a Reservation or Request (plates, notes) are erased. */
    bookingDetailsMonths: integer().notNull().default(24),
    auditMonths: integer(),
    lastRunAt: timestamp({ withTimezone: true }),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "retention_policies_ranges",
      sql`${t.notificationsDays} between 30 and 3650 and ${t.accessRequestsDays} between 30 and 3650
        and ${t.invitationsDays} between 7 and 3650 and ${t.messagesDays} between 30 and 3650 and ${t.bookingDetailsMonths} between 6 and 120
        and (${t.auditMonths} is null or ${t.auditMonths} between 12 and 120)`,
    ),
  ],
);

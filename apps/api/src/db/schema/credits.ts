import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { people } from "./auth.ts";
import { reservations } from "./booking.ts";
import { serviceRequests } from "./requests.ts";
import { organizations } from "./organizations.ts";
import { clientAccounts } from "./structure.ts";

/**
 * The Credits of a Client Account (ADR 0008). The balance is never stored: it is the sum of the
 * Wallet's Ledger Entries, so there is no counter to drift.
 */
export const wallets = pgTable(
  "wallets",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    clientAccountId: uuid().notNull(),
    /** Credits added at the start of every month (UTC). 0 turns the recharge off. */
    monthlyRecharge: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "wallets_account_fk",
      columns: [t.clientAccountId, t.organizationId],
      foreignColumns: [clientAccounts.id, clientAccounts.organizationId],
    }),
    unique().on(t.id, t.organizationId),
    unique().on(t.clientAccountId),
    check("wallets_recharge_not_negative", sql`${t.monthlyRecharge} >= 0`),
  ],
);

export const LEDGER_KINDS = [
  "adjustment",
  "recharge",
  "reservation",
  "refund",
  "request",
  "request_refund",
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export const ledgerKind = pgEnum("ledger_kind", LEDGER_KINDS);

/** One movement of Credits. Append-only: a mistake is corrected with another entry. */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    walletId: uuid().notNull(),
    /** Positive adds Credits to the Wallet, negative spends them. */
    amount: integer().notNull(),
    kind: ledgerKind().notNull(),
    /** The Member the movement counts against, for Allocations. */
    personId: uuid().references(() => people.id),
    reservationId: uuid().references(() => reservations.id),
    requestId: uuid().references(() => serviceRequests.id),
    /** The month a recharge belongs to, YYYY-MM: a month is recharged only once. */
    period: text(),
    note: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "ledger_entries_wallet_fk",
      columns: [t.walletId, t.organizationId],
      foreignColumns: [wallets.id, wallets.organizationId],
    }),
    check("ledger_entries_amount_not_zero", sql`${t.amount} <> 0`),
    // A Reservation is charged once and refunded once, however the requests race.
    uniqueIndex("ledger_entries_one_per_reservation")
      .on(t.reservationId, t.kind)
      .where(sql`${t.reservationId} is not null`),
    uniqueIndex("ledger_entries_one_per_request")
      .on(t.requestId, t.kind)
      .where(sql`${t.requestId} is not null`),
    uniqueIndex("ledger_entries_one_recharge_per_period")
      .on(t.walletId, t.period)
      .where(sql`${t.kind} = 'recharge'`),
    index().on(t.walletId, t.createdAt),
    index().on(t.personId, t.createdAt),
  ],
);

/** What a Member may spend of the Wallet each month. No row means no limit beyond the balance. */
export const allocations = pgTable(
  "allocations",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    walletId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    monthlyLimit: integer().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "allocations_wallet_fk",
      columns: [t.walletId, t.organizationId],
      foreignColumns: [wallets.id, wallets.organizationId],
    }),
    unique().on(t.walletId, t.personId),
    check("allocations_limit_not_negative", sql`${t.monthlyLimit} >= 0`),
  ],
);

export const CREDIT_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type CreditRequestStatus = (typeof CREDIT_REQUEST_STATUSES)[number];
export const creditRequestStatus = pgEnum("credit_request_status", CREDIT_REQUEST_STATUSES);

/** A Member asks for more Credits this month; approving raises their Allocation for the month. */
export const creditRequests = pgTable(
  "credit_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    organizationId: uuid().notNull(),
    walletId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    amount: integer().notNull(),
    reason: text(),
    status: creditRequestStatus().notNull().default("pending"),
    /** The month it applies to, YYYY-MM, fixed when it is approved. */
    period: text(),
    decidedBy: uuid().references(() => people.id),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "credit_requests_wallet_fk",
      columns: [t.walletId, t.organizationId],
      foreignColumns: [wallets.id, wallets.organizationId],
    }),
    check("credit_requests_amount_positive", sql`${t.amount} > 0`),
    index().on(t.walletId, t.status),
  ],
);

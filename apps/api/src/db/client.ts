import postgres, { type PostgresTransactionContext, param } from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract, Models } from "./generated/contract.d.ts";
import contractJson from "./generated/contract.json" with { type: "json" };

export type { Models };

const contract = contractFromJson<Contract>(contractJson);

/** One client per process: it owns a connection pool, which `close` ends. */
export function createDb(connectionString: string) {
  const db = postgres({ contract, url: connectionString });
  return { db, close: () => db.close() };
}

export type Database = ReturnType<typeof createDb>["db"];

/**
 * What a callback of `db.transaction` receives: the same queries, inside the transaction. Its
 * statements share one connection, so await each before the next: never `Promise.all` on a `tx`.
 */
export type Tx = PostgresTransactionContext<Contract>;

/** For code that works the same inside or outside a transaction. */
export type Executor = Pick<Database, "orm"> | Pick<Tx, "orm">;

type Json = NonNullable<Models.public_AuditRecords["metadata"]>;

/** Already parsed JSON, for a `jsonb` column. */
export const json = (value: Record<string, unknown>) => value as Json;

/** An instant as a parameter of a raw query, which cannot take a `Date` as it is. */
export const instant = (date: Date) => param(date, { codecId: "pg/timestamptz-date@1" });

/** Text or NULL as a parameter of a raw query, which cannot tell the type of a bare NULL. */
export const optionalText = (text: string | null) => param(text, { codecId: "pg/text@1" });

/** The row a write by id changed. Fails, and rolls the transaction back, when it is gone. */
export function mustExist<Row>(row: Row | null): Row {
  if (row === null) throw new Error("The row to change no longer exists");
  return row;
}

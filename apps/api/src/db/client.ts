import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "./generated/client.ts";

export { Prisma };

/** One client per process: it owns a connection pool, which `close` ends. */
export function createDb(connectionString: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  return { db, close: () => db.$disconnect() };
}

export type Database = PrismaClient;

/** What a callback of `db.$transaction` receives: the same queries, inside the transaction. */
export type Tx = Prisma.TransactionClient;

/** For code that works the same inside or outside a transaction. */
export type Executor = Database | Tx;

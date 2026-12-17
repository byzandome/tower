import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "./schema/index.ts";

export function createDb(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  return { pool, db: drizzle(pool, { schema, casing: "snake_case" }) };
}

export type Database = ReturnType<typeof createDb>["db"];

export function runMigrations(db: Database, migrationsFolder: string) {
  return migrate(db, { migrationsFolder });
}

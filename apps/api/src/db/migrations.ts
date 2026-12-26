import { createPostgresControlClient } from "@prisma/orm-postgres/control";
import pg from "pg";
import contract from "./generated/contract.json" with { type: "json" };

/**
 * Applies the migrations of `prisma/migrations` that the database has not seen yet, up to the
 * contract this build was compiled with. It is what `prisma db migrate` does, without the CLI,
 * which cannot be bundled into the compiled `tower-migrate`. Returns the names it applied.
 */
export async function runMigrations(connectionString: string, folder: string) {
  // One runner at a time, even when several instances start together: Prisma alone makes the
  // second one fail. The lock ends with its connection.
  const lock = new pg.Client({ connectionString });
  await lock.connect();
  const client = createPostgresControlClient({ connection: connectionString });
  try {
    await lock.query("select pg_advisory_lock(7242001)");
    const result = await client.migrate({
      contract,
      migrationsDir: folder,
      invocation: { cwd: process.cwd(), configPath: undefined, dbGiven: true },
    });
    if (!result.ok) throw result.failure;
    return result.value.applied.map((migration) => migration.dirName);
  } finally {
    await client.close();
    await lock.end();
  }
}

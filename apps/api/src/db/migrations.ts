import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

/**
 * Applies the SQL migrations of `prisma/migrations` that the database has not seen yet, in order.
 * It keeps the bookkeeping table of `prisma migrate deploy`, so both can be used on one database.
 * This exists because the Prisma CLI cannot be bundled into the compiled `tower-migrate`.
 */
export async function runMigrations(connectionString: string, folder: string) {
  const names = (await readdir(folder, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    // One runner at a time, even when several instances start together.
    await client.query("select pg_advisory_lock(7242001)");
    await client.query(`
      create table if not exists "_prisma_migrations" (
        id varchar(36) primary key not null,
        checksum varchar(64) not null,
        finished_at timestamptz,
        migration_name varchar(255) not null,
        logs text,
        rolled_back_at timestamptz,
        started_at timestamptz not null default now(),
        applied_steps_count integer not null default 0
      )`);
    const done = await client.query<{ migration_name: string; checksum: string }>(
      `select migration_name, checksum from "_prisma_migrations"
       where finished_at is not null and rolled_back_at is null`,
    );
    const applied = new Map(done.rows.map((row) => [row.migration_name, row.checksum]));
    const ran: string[] = [];
    for (const name of names) {
      const sql = await readFile(join(folder, name, "migration.sql"), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const previous = applied.get(name);
      if (previous !== undefined) {
        if (previous !== checksum)
          throw new Error(`Migration ${name} changed after it was applied`);
        continue;
      }
      const id = randomUUID();
      await client.query(
        `insert into "_prisma_migrations" (id, checksum, migration_name) values ($1, $2, $3)`,
        [id, checksum, name],
      );
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query(
          `update "_prisma_migrations" set finished_at = now(), applied_steps_count = 1 where id = $1`,
          [id],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        await client.query(`delete from "_prisma_migrations" where id = $1`, [id]);
        throw new Error(`Migration ${name} failed: ${String(error)}`);
      }
      ran.push(name);
    }
    return ran;
  } finally {
    await client.end();
  }
}

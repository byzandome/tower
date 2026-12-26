import type { Database, Tx } from "../src/db/client.ts";

/** Runs a fixed SQL statement as it is, to try what the ORM would never do. */
export function runSql(db: Pick<Database | Tx, "raw" | "execute">, statement: string) {
  const template = Object.assign([statement], { raw: [statement] });
  return db.execute(db.raw.sql(template).affectedCount().build());
}

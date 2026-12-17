import { createDb } from "./client.ts";
import { organizations } from "./schema/index.ts";

// Demo data for local development only. Safe to run more than once.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed in production");

const { db, pool } = createDb(url);

await db
  .insert(organizations)
  .values([
    { name: "Mirador Realty", slug: "mirador" },
    { name: "Parque Norte Properties", slug: "parque-norte" },
  ])
  .onConflictDoNothing({ target: organizations.slug });

await pool.end();

import { fileURLToPath } from "node:url";
import { createDb, runMigrations } from "./client.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { db, pool } = createDb(url);
await runMigrations(db, fileURLToPath(new URL("../../drizzle", import.meta.url)));
await pool.end();

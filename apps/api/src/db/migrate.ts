import { fileURLToPath } from "node:url";
import { runMigrations } from "./migrations.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

// A compiled executable has no source tree, so the folder can be named explicitly.
const folder =
  process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL("../../prisma/migrations", import.meta.url));
const ran = await runMigrations(url, folder);
console.log(ran.length > 0 ? `Applied ${ran.join(", ")}` : "Database is up to date");

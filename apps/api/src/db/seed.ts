import { createDb } from "./client.ts";

// Demo data for local development only. Safe to run more than once.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed in production");

const { db, close } = createDb(url);

await db.orm.public.Organizations.createAndCount(
  [
    { name: "Mirador Realty", slug: "mirador" },
    { name: "Parque Norte Properties", slug: "parque-norte" },
  ],
  { onConflict: "skip" },
);

await close();

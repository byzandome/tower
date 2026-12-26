import { defineConfig } from "prisma/config";

// Used by the Prisma CLI only (generate, migrate diff, db pull). The API reads DATABASE_URL itself.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "postgres://tower:tower@localhost:5432/tower" },
});

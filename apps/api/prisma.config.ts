import { defineConfig } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";

// Used by the Prisma CLI only (contract emit, migration plan). The API reads DATABASE_URL itself.
export default definePrismaConfig({
  orm: defineConfig({
    contract: "prisma/contract.prisma",
    output: "src/db/generated",
    migrations: { dir: "prisma/migrations" },
    db: { connection: process.env.DATABASE_URL ?? "postgres://tower:tower@localhost:5432/tower" },
  }),
});

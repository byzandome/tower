import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDb, runMigrations } from "./client.js";
import { organizations } from "./schema/index.js";

let container: StartedPostgreSqlContainer;
let handle: ReturnType<typeof createDb>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17").start();
  handle = createDb(container.getConnectionUri());
  await runMigrations(handle.db, fileURLToPath(new URL("../../drizzle", import.meta.url)));
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await container?.stop();
});

it("stores an organization with generated id and timestamp", async () => {
  const [org] = await handle.db
    .insert(organizations)
    .values({ name: "Acme Realty", slug: "acme" })
    .returning();
  expect(org?.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(org?.createdAt).toBeInstanceOf(Date);
});

it("rejects a duplicate slug", async () => {
  await handle.db.insert(organizations).values({ name: "One", slug: "dup" });
  await expect(
    handle.db.insert(organizations).values({ name: "Two", slug: "dup" }),
  ).rejects.toThrow();
});

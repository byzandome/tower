import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDb } from "./client.ts";
import { runMigrations } from "./migrations.ts";

let container: StartedPostgreSqlContainer;
let handle: ReturnType<typeof createDb>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17").start();
  handle = createDb(container.getConnectionUri());
  await runMigrations(
    container.getConnectionUri(),
    fileURLToPath(new URL("../../prisma/migrations", import.meta.url)),
  );
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await container?.stop();
});

it("stores an organization with generated id and timestamp", async () => {
  const org = await handle.db.orm.public.Organizations.create({
    name: "Acme Realty",
    slug: "acme",
  });
  expect(org?.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(org?.createdAt).toBeInstanceOf(Date);
});

it("rejects a duplicate slug", async () => {
  await handle.db.orm.public.Organizations.create({ name: "One", slug: "dup" });
  await expect(
    handle.db.orm.public.Organizations.create({ name: "Two", slug: "dup" }),
  ).rejects.toThrow();
});

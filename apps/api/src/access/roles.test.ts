import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { auditRecords } from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminPersonId: string;
let adminB: string;

const base = () => `/organizations/${orgA.id}`;

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  const a = await c.onboard(orgA, "admin-a@example.com");
  admin = a.cookie;
  adminPersonId = a.personId;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).cookie;
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

const roleBody = (name: string, permissions: string[]) => ({ name, permissions });

it("publishes the fixed permission catalog", async () => {
  const res = await c.get("/permissions", admin);
  expect(res.json()).toContain("roles.manage");
});

it("creates, edits and lists custom roles, rejecting unknown permissions and duplicates", async () => {
  const created = await c.post(
    `${base()}/roles`,
    roleBody("Front desk", ["people.view", "buildings.view"]),
    admin,
  );
  expect(created.statusCode).toBe(201);
  const id = (created.json() as { id: string }).id;
  expect((await c.post(`${base()}/roles`, roleBody("Front desk", []), admin)).statusCode).toBe(409);
  expect(
    (await c.post(`${base()}/roles`, roleBody("Bad", ["rule.the.world"]), admin)).statusCode,
  ).toBe(400);

  const updated = await c.put(
    `${base()}/roles/${id}`,
    roleBody("Reception", ["people.view", "people.view"]),
    admin,
  );
  expect(updated.json()).toMatchObject({ name: "Reception", permissions: ["people.view"] });
  const names = ((await c.get(`${base()}/roles`, admin)).json() as { name: string }[]).map(
    (r) => r.name,
  );
  expect(names).toEqual(["Administrator", "Reception"]);
});

it("keeps base roles fixed and other Organizations out", async () => {
  const [administrator] = (await c.get(`${base()}/roles`, admin)).json() as { id: string }[];
  expect(
    (await c.put(`${base()}/roles/${administrator!.id}`, roleBody("Boss", []), admin)).statusCode,
  ).toBe(409);
  expect((await c.del(`${base()}/roles/${administrator!.id}`, admin)).statusCode).toBe(409);
  expect((await c.get(`${base()}/roles`, adminB)).statusCode).toBe(403);
  expect(
    (await c.put(`/organizations/${orgB.id}/roles/${administrator!.id}`, roleBody("x", []), adminB))
      .statusCode,
  ).toBe(404);
});

it("assigns a role to a member and takes effect immediately", async () => {
  const [reception] = (
    (await c.get(`${base()}/roles`, admin)).json() as { id: string; name: string }[]
  ).filter((r) => r.name === "Reception");
  const second = await c.onboard(orgA, "second@example.com");
  expect((await c.get(`${base()}/buildings`, second.cookie)).statusCode).toBe(200);

  const res = await c.put(
    `${base()}/members/${second.personId}/role`,
    { roleId: reception!.id },
    admin,
  );
  expect(res.statusCode).toBe(204);
  expect((await c.get(`${base()}/buildings`, second.cookie)).statusCode).toBe(403);
  expect((await c.get(`${base()}/members`, second.cookie)).statusCode).toBe(200);

  const members = (await c.get(`${base()}/members`, admin)).json() as {
    email: string;
    roleId: string;
  }[];
  expect(members.find((m) => m.email === "second@example.com")?.roleId).toBe(reception!.id);
});

it("refuses to delete a role in use and deletes it once free", async () => {
  const roles = (await c.get(`${base()}/roles`, admin)).json() as { id: string; name: string }[];
  const reception = roles.find((r) => r.name === "Reception")!;
  const administrator = roles.find((r) => r.name === "Administrator")!;
  expect((await c.del(`${base()}/roles/${reception.id}`, admin)).statusCode).toBe(409);

  const members = (await c.get(`${base()}/members`, admin)).json() as {
    personId: string;
    email: string;
  }[];
  const second = members.find((m) => m.email === "second@example.com")!;
  await c.put(`${base()}/members/${second.personId}/role`, { roleId: administrator.id }, admin);
  expect((await c.del(`${base()}/roles/${reception.id}`, admin)).statusCode).toBe(204);
});

it("never leaves the Organization without an Administrator", async () => {
  const created = await c.post(`${base()}/roles`, roleBody("Nobody", []), admin);
  const id = (created.json() as { id: string }).id;
  // Two administrators: one can step down.
  const members = (await c.get(`${base()}/members`, admin)).json() as {
    personId: string;
    email: string;
  }[];
  const second = members.find((m) => m.email === "second@example.com")!;
  expect(
    (await c.put(`${base()}/members/${second.personId}/role`, { roleId: id }, admin)).statusCode,
  ).toBe(204);
  // The last one cannot.
  expect(
    (await c.put(`${base()}/members/${adminPersonId}/role`, { roleId: id }, admin)).statusCode,
  ).toBe(409);
});

it("audits role changes", async () => {
  const actions = (
    await handle.db.select().from(auditRecords).where(eq(auditRecords.organizationId, orgA.id))
  ).map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "role.created",
      "role.updated",
      "role.deleted",
      "membership.role_changed",
    ]),
  );
});

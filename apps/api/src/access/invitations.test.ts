import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient } from "../../test/helpers.ts";
import type { TokenOptions } from "../../test/issuer.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: { id: string; adminRoleId: string };
let orgB: { id: string; adminRoleId: string };
let adminToken: string;

const post = (url: string, body: unknown, accessToken?: string) => c.post(url, body, accessToken);
const accept = async (token: string, account: TokenOptions) =>
  post("/invitations/accept", { token }, await t.issuer.token(account));

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  await c.onboard(orgA, "admin-a@example.com");
  await c.onboard(orgB, "admin-b@example.com");
  adminToken = await c.signIn("admin-a@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("creates an Organization with its Administrator role holding the whole catalog", async () => {
  const admin = await handle.db.orm.public.Roles.where({ id: orgA.adminRoleId }).first();
  expect(admin).toMatchObject({ name: "Administrator", isBase: true });
  expect(admin!.permissions).toContain("people.invite");
});

it("lets an Administrator invite, and the invited Person joins with their own account", async () => {
  const res = await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "Newcomer@Example.com", roleId: orgA.adminRoleId },
    adminToken,
  );
  expect(res.statusCode).toBe(201);
  expect(res.json()).not.toHaveProperty("token");

  const accepted = await accept(c.tokenFor("newcomer@example.com"), {
    email: "newcomer@example.com",
    name: "New Comer",
  });
  expect(accepted.statusCode).toBe(201);
  const person = await handle.db.orm.public.People.where({ email: "newcomer@example.com" }).first();
  expect(person).toMatchObject({
    name: "New Comer",
    keycloakSub: t.issuer.subjectOf("newcomer@example.com"),
  });
  const rows = await handle.db.orm.public.Memberships.where({ personId: person!.id }).all();
  expect(rows).toMatchObject([{ organizationId: orgA.id, roleId: orgA.adminRoleId }]);
  expect((await c.get("/me", await c.signIn("newcomer@example.com"))).statusCode).toBe(200);
});

it("makes an invitation single-use", async () => {
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "once@example.com", roleId: orgA.adminRoleId },
    adminToken,
  );
  const token = c.tokenFor("once@example.com");
  expect((await accept(token, { email: "once@example.com" })).statusCode).toBe(201);
  expect((await accept(token, { email: "once@example.com" })).statusCode).toBe(400);
});

it("rejects an expired invitation", async () => {
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "late@example.com", roleId: orgA.adminRoleId },
    adminToken,
  );
  await handle.db.orm.public.Invitations.where({ email: "late@example.com" }).updateAndCount({
    expiresAt: new Date(Date.now() - 1000),
  });
  const res = await accept(c.tokenFor("late@example.com"), {
    email: "late@example.com",
    name: "Late",
  });
  expect(res.statusCode).toBe(400);
});

it("revokes the earlier link when the same email is invited again", async () => {
  const invite = () =>
    post(
      `/organizations/${orgA.id}/invitations`,
      { email: "again@example.com", roleId: orgA.adminRoleId },
      adminToken,
    );
  await invite();
  const first = c.tokenFor("again@example.com");
  await invite();
  const second = c.tokenFor("again@example.com");
  expect(first).not.toBe(second);
  expect((await accept(first, { email: "again@example.com" })).statusCode).toBe(400);
  expect((await accept(second, { email: "again@example.com" })).statusCode).toBe(201);
});

it("does not let an Administrator of one Organization invite into another", async () => {
  const res = await post(
    `/organizations/${orgB.id}/invitations`,
    { email: "intruder@example.com", roleId: orgB.adminRoleId },
    adminToken,
  );
  expect(res.statusCode).toBe(403);
});

it("does not accept a role from a different Organization", async () => {
  const res = await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "crossrole@example.com", roleId: orgB.adminRoleId },
    adminToken,
  );
  expect(res.statusCode).toBe(404);
});

it("needs an access token to invite and to accept", async () => {
  const body = { email: "x@example.com", roleId: orgA.adminRoleId };
  expect((await post(`/organizations/${orgA.id}/invitations`, body)).statusCode).toBe(401);
  expect((await post(`/organizations/${orgA.id}/invitations`, body, adminToken)).statusCode).toBe(
    201,
  );
  const token = c.tokenFor("x@example.com");
  expect((await post("/invitations/accept", { token })).statusCode).toBe(401);
});

it("accepts only the invited email, verified, and creates nobody otherwise", async () => {
  const email = "careful@example.com";
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email, roleId: orgA.adminRoleId },
    adminToken,
  );
  const token = c.tokenFor(email);
  expect((await accept(token, { email: "thief@example.com" })).statusCode).toBe(403);
  expect((await accept(token, { email, emailVerified: false })).statusCode).toBe(403);
  const people = handle.db.orm.public.People.where((r) => r.email.in([email, "thief@example.com"]));
  expect(await people.all()).toHaveLength(0);
  expect((await accept(token, { email: "Careful@Example.com", subject: "s-1" })).statusCode).toBe(
    201,
  );
});

it("does not hand a Person over to another account with the same email", async () => {
  const email = "admin-b@example.com";
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email, roleId: orgA.adminRoleId },
    adminToken,
  );
  const res = await accept(c.tokenFor(email), { email, subject: "registered-again" });
  expect(res.statusCode).toBe(409);
});

it("lets an existing Person join another Organization only with the invited email", async () => {
  await post(
    `/organizations/${orgB.id}/invitations`,
    { email: "admin-a@example.com", roleId: orgB.adminRoleId },
    await c.signIn("admin-b@example.com"),
  );
  const token = c.tokenFor("admin-a@example.com");

  const wrong = await accept(token, { email: "newcomer@example.com" });
  expect(wrong.statusCode).toBe(403);

  const ok = await accept(token, { email: "admin-a@example.com" });
  expect(ok.statusCode).toBe(201);
  const person = await handle.db.orm.public.People.where({ email: "admin-a@example.com" }).first();
  const rows = await handle.db.orm.public.Memberships.where({ personId: person!.id }).all();
  const byId = (a: string, b: string) => a.localeCompare(b);
  expect(rows.map((r) => r.organizationId).sort(byId)).toEqual([orgA.id, orgB.id].sort(byId));
});

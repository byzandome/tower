import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { invitations, memberships, people, roles } from "../db/schema/index.ts";
import { InvitationsService } from "./invitations.service.ts";
import { OrganizationsService } from "./organizations.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let orgA: { id: string; adminRoleId: string };
let orgB: { id: string; adminRoleId: string };
let adminCookie: string;

const PASSWORD = "a long enough password";
const headers = { "content-type": "application/json", origin: "http://localhost:3001" };
const post = (url: string, body: unknown, cookie?: string) =>
  t.app.inject({
    method: "POST",
    url,
    payload: JSON.stringify(body),
    headers: cookie ? { ...headers, cookie } : headers,
  });

const lastTokenFor = (email: string) => {
  const mail = [...t.mails].reverse().find((m) => m.to === email && m.text.includes("token="));
  return mail?.text.match(/token=([\w-]+)/)?.[1] ?? "";
};

async function newOrganization(slug: string) {
  const { organization, roles: created } = await t.app
    .get(OrganizationsService)
    .create({ name: slug, slug });
  return { id: organization.id, adminRoleId: created[0]!.id };
}

async function signIn(email: string) {
  const res = await post("/api/auth/sign-in/email", { email, password: PASSWORD });
  expect(res.statusCode).toBe(200);
  return res.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

/** Full path: invitation by the platform, then acceptance by the invited Person. */
async function onboardAdmin(org: { id: string; adminRoleId: string }, email: string) {
  await t.app
    .get(InvitationsService)
    .invite({ organizationId: org.id, email, roleId: org.adminRoleId, invitedBy: null });
  const res = await post("/invitations/accept", {
    token: lastTokenFor(email),
    name: "Admin",
    password: PASSWORD,
  });
  expect(res.statusCode).toBe(201);
}

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  orgA = await newOrganization("alpha");
  orgB = await newOrganization("beta");
  await onboardAdmin(orgA, "admin-a@example.com");
  await onboardAdmin(orgB, "admin-b@example.com");
  adminCookie = await signIn("admin-a@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("creates an Organization with its Administrator role holding the whole catalog", async () => {
  const [admin] = await handle.db.select().from(roles).where(eq(roles.id, orgA.adminRoleId));
  expect(admin).toMatchObject({ name: "Administrator", isBase: true });
  expect(admin!.permissions).toContain("people.invite");
});

it("lets an Administrator invite, and the invited Person joins with a verified account", async () => {
  const res = await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "Newcomer@Example.com", roleId: orgA.adminRoleId },
    adminCookie,
  );
  expect(res.statusCode).toBe(201);
  expect(res.json()).not.toHaveProperty("token");

  const accept = await post("/invitations/accept", {
    token: lastTokenFor("newcomer@example.com"),
    name: "New Comer",
    password: PASSWORD,
  });
  expect(accept.statusCode).toBe(201);
  const [person] = await handle.db
    .select()
    .from(people)
    .where(eq(people.email, "newcomer@example.com"));
  expect(person?.emailVerified).toBe(true);
  const rows = await handle.db
    .select()
    .from(memberships)
    .where(eq(memberships.personId, person!.id));
  expect(rows).toMatchObject([{ organizationId: orgA.id, roleId: orgA.adminRoleId }]);
  await signIn("newcomer@example.com");
});

it("makes an invitation single-use", async () => {
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "once@example.com", roleId: orgA.adminRoleId },
    adminCookie,
  );
  const token = lastTokenFor("once@example.com");
  expect(
    (await post("/invitations/accept", { token, name: "Once", password: PASSWORD })).statusCode,
  ).toBe(201);
  expect(
    (await post("/invitations/accept", { token, name: "Twice", password: PASSWORD })).statusCode,
  ).toBe(400);
});

it("rejects an expired invitation", async () => {
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "late@example.com", roleId: orgA.adminRoleId },
    adminCookie,
  );
  await handle.db
    .update(invitations)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(invitations.email, "late@example.com"));
  const res = await post("/invitations/accept", {
    token: lastTokenFor("late@example.com"),
    name: "Late",
    password: PASSWORD,
  });
  expect(res.statusCode).toBe(400);
});

it("revokes the earlier link when the same email is invited again", async () => {
  const invite = () =>
    post(
      `/organizations/${orgA.id}/invitations`,
      { email: "again@example.com", roleId: orgA.adminRoleId },
      adminCookie,
    );
  await invite();
  const first = lastTokenFor("again@example.com");
  await invite();
  const second = lastTokenFor("again@example.com");
  expect(first).not.toBe(second);
  expect(
    (await post("/invitations/accept", { token: first, name: "A", password: PASSWORD })).statusCode,
  ).toBe(400);
  expect(
    (await post("/invitations/accept", { token: second, name: "A", password: PASSWORD }))
      .statusCode,
  ).toBe(201);
});

it("does not let an Administrator of one Organization invite into another", async () => {
  const res = await post(
    `/organizations/${orgB.id}/invitations`,
    { email: "intruder@example.com", roleId: orgB.adminRoleId },
    adminCookie,
  );
  expect(res.statusCode).toBe(403);
});

it("does not accept a role from a different Organization", async () => {
  const res = await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "crossrole@example.com", roleId: orgB.adminRoleId },
    adminCookie,
  );
  expect(res.statusCode).toBe(404);
});

it("requires a session to invite, and a long password to accept", async () => {
  expect(
    (
      await post(`/organizations/${orgA.id}/invitations`, {
        email: "x@example.com",
        roleId: orgA.adminRoleId,
      })
    ).statusCode,
  ).toBe(401);
  await post(
    `/organizations/${orgA.id}/invitations`,
    { email: "weak@example.com", roleId: orgA.adminRoleId },
    adminCookie,
  );
  const res = await post("/invitations/accept", {
    token: lastTokenFor("weak@example.com"),
    name: "Weak",
    password: "short",
  });
  expect(res.statusCode).toBe(400);
});

it("lets an existing Person join another Organization only with the invited email", async () => {
  await post(
    `/organizations/${orgB.id}/invitations`,
    { email: "admin-a@example.com", roleId: orgB.adminRoleId },
    await signIn("admin-b@example.com"),
  );
  const token = lastTokenFor("admin-a@example.com");

  const wrong = await post("/invitations/join", { token }, await signIn("newcomer@example.com"));
  expect(wrong.statusCode).toBe(403);

  const ok = await post("/invitations/join", { token }, adminCookie);
  expect(ok.statusCode).toBe(201);
  const [person] = await handle.db
    .select()
    .from(people)
    .where(eq(people.email, "admin-a@example.com"));
  const rows = await handle.db
    .select()
    .from(memberships)
    .where(eq(memberships.personId, person!.id));
  expect(rows.map((r) => r.organizationId).sort()).toEqual([orgA.id, orgB.id].sort());
});

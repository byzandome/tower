import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { BaseRolesSync } from "../access/base-roles-sync.ts";
import { InvitationsService } from "../access/invitations.service.ts";
import { OrganizationsService } from "../access/organizations.service.ts";
import { PERMISSIONS } from "../access/permissions.ts";
import { createDb } from "../db/client.ts";
import { auditRecords, roles } from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let org: { id: string; adminRoleId: string };
let other: { id: string; adminRoleId: string };
let adminId: string;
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
const tokenFor = (email: string) =>
  [...t.mails]
    .reverse()
    .find((m) => m.to === email && m.text.includes("token="))
    ?.text.match(/token=([\w-]+)/)?.[1] ?? "";

async function newOrganization(slug: string) {
  const { organization, roles: created } = await t.app
    .get(OrganizationsService)
    .create({ name: slug, slug });
  return { id: organization.id, adminRoleId: created[0]!.id };
}

async function onboard(target: { id: string; adminRoleId: string }, email: string) {
  await t.app
    .get(InvitationsService)
    .invite({ organizationId: target.id, email, roleId: target.adminRoleId, invitedBy: null });
  const res = await post("/invitations/accept", {
    token: tokenFor(email),
    name: "Admin",
    password: PASSWORD,
  });
  expect(res.statusCode).toBe(201);
  const signIn = await post("/api/auth/sign-in/email", { email, password: PASSWORD });
  return {
    personId: (res.json() as { personId: string }).personId,
    cookie: signIn.cookies.map((c) => `${c.name}=${c.value}`).join("; "),
  };
}

const forOrg = (organizationId: string) =>
  handle.db.select().from(auditRecords).where(eq(auditRecords.organizationId, organizationId));

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  org = await newOrganization("audited");
  other = await newOrganization("elsewhere");
  const admin = await onboard(org, "admin@example.com");
  adminId = admin.personId;
  adminCookie = admin.cookie;
  await onboard(other, "other@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("records who did what, in the same order it happened", async () => {
  const rows = (await forOrg(org.id)).sort((a, b) => +a.occurredAt - +b.occurredAt);
  expect(rows.map((r) => [r.action, r.actorKind])).toEqual([
    ["organization.created", "platform"],
    ["invitation.created", "platform"],
    ["invitation.accepted", "person"],
  ]);
  expect(rows[2]!.actorPersonId).toBe(adminId);
});

it("records an Administrator's invitation with that person as the actor", async () => {
  await post(
    `/organizations/${org.id}/invitations`,
    { email: "guest@example.com", roleId: org.adminRoleId },
    adminCookie,
  );
  const created = (await forOrg(org.id)).filter(
    (r) => r.action === "invitation.created" && r.actorKind === "person",
  );
  expect(created).toHaveLength(1);
  expect(created[0]!.actorPersonId).toBe(adminId);
});

it("keeps personal data out of the entries", async () => {
  const text = JSON.stringify(await forOrg(org.id));
  expect(text).not.toContain("@example.com");
});

it("leaves no entry behind when the audited action is refused", async () => {
  const before = (await forOrg(org.id)).length;
  const res = await post(
    `/organizations/${org.id}/invitations`,
    { email: "admin@example.com", roleId: org.adminRoleId },
    adminCookie,
  );
  expect(res.statusCode).toBe(409);
  expect(await forOrg(org.id)).toHaveLength(before);
});

it("cannot be changed or erased, even with direct SQL", async () => {
  await expect(handle.pool.query("UPDATE audit_records SET action = 'x'")).rejects.toThrow(
    "append-only",
  );
  await expect(handle.pool.query("DELETE FROM audit_records")).rejects.toThrow("append-only");
  await expect(handle.pool.query("TRUNCATE audit_records")).rejects.toThrow("append-only");
});

it("is readable by those holding audit.view, newest first and paged", async () => {
  const all = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records`,
    headers: { cookie: adminCookie },
  });
  expect(all.statusCode).toBe(200);
  const items = all.json() as { occurredAt: string; organizationId: string }[];
  expect(items.length).toBeGreaterThanOrEqual(4);
  expect(items.every((i) => i.organizationId === org.id)).toBe(true);
  expect(new Date(items[0]!.occurredAt) >= new Date(items[1]!.occurredAt)).toBe(true);

  const page = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records?limit=1&before=${encodeURIComponent(items[0]!.occurredAt)}`,
    headers: { cookie: adminCookie },
  });
  expect((page.json() as unknown[]).length).toBe(1);
});

it("is not readable without a session or from another Organization", async () => {
  const anonymous = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records`,
  });
  expect(anonymous.statusCode).toBe(401);
  const otherAdmin = await post("/api/auth/sign-in/email", {
    email: "other@example.com",
    password: PASSWORD,
  });
  const cookie = otherAdmin.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const res = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records`,
    headers: { cookie },
  });
  expect(res.statusCode).toBe(403);
});

it("brings base roles up to the current permission catalog at start-up", async () => {
  await handle.db
    .update(roles)
    .set({ permissions: ["people.view"] })
    .where(eq(roles.id, org.adminRoleId));
  await t.app.get(BaseRolesSync).sync();
  const [role] = await handle.db.select().from(roles).where(eq(roles.id, org.adminRoleId));
  expect(role!.permissions).toEqual([...PERMISSIONS]);
});

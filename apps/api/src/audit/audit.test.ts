import { runSql } from "../../test/sql.ts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { BaseRolesSync } from "../access/base-roles-sync.ts";
import { PERMISSIONS } from "../access/permissions.ts";
import { createDb } from "../db/client.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let org: { id: string; adminRoleId: string };
let other: { id: string; adminRoleId: string };
let adminId: string;
let adminToken: string;

const post = (url: string, body: unknown, accessToken?: string) => c.post(url, body, accessToken);

const forOrg = (organizationId: string) =>
  handle.db.orm.public.AuditRecords.where({ organizationId: organizationId }).all();

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  org = await c.newOrganization("audited");
  other = await c.newOrganization("elsewhere");
  const admin = await c.onboard(org, "admin@example.com");
  adminId = admin.personId;
  adminToken = admin.accessToken;
  await c.onboard(other, "other@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.close();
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
    adminToken,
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
    adminToken,
  );
  expect(res.statusCode).toBe(409);
  expect(await forOrg(org.id)).toHaveLength(before);
});

it("cannot be changed or erased, even with direct SQL", async () => {
  await expect(runSql(handle.db, "UPDATE audit_records SET action = 'x'")).rejects.toThrow(
    "append-only",
  );
  await expect(runSql(handle.db, "DELETE FROM audit_records")).rejects.toThrow("append-only");
  await expect(runSql(handle.db, "TRUNCATE audit_records")).rejects.toThrow("append-only");
});

it("is readable by those holding audit.view, newest first and paged", async () => {
  const all = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records`,
    headers: { authorization: `Bearer ${adminToken}` },
  });
  expect(all.statusCode).toBe(200);
  const items = all.json() as { occurredAt: string; organizationId: string }[];
  expect(items.length).toBeGreaterThanOrEqual(4);
  expect(items.every((i) => i.organizationId === org.id)).toBe(true);
  expect(new Date(items[0]!.occurredAt) >= new Date(items[1]!.occurredAt)).toBe(true);

  const page = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records?limit=1&before=${encodeURIComponent(items[0]!.occurredAt)}`,
    headers: { authorization: `Bearer ${adminToken}` },
  });
  expect((page.json() as unknown[]).length).toBe(1);
});

it("is not readable without a session or from another Organization", async () => {
  const anonymous = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records`,
  });
  expect(anonymous.statusCode).toBe(401);
  const accessToken = await c.signIn("other@example.com");
  const res = await t.app.inject({
    method: "GET",
    url: `/organizations/${org.id}/audit-records`,
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(res.statusCode).toBe(403);
});

it("brings base roles up to the current permission catalog at start-up", async () => {
  await handle.db.orm.public.Roles.where({ id: org.adminRoleId }).updateAndCount({
    permissions: ["people.view"],
  });
  await t.app.get(BaseRolesSync).sync();
  const role = await handle.db.orm.public.Roles.where({ id: org.adminRoleId }).first();
  expect(role!.permissions).toEqual([...PERMISSIONS]);
});

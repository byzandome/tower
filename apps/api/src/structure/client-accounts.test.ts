import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import {
  auditRecords,
  buildings,
  clientAccountBuildings,
  clientAccountMembers,
  roles,
} from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let viewer: string;
let accountId: string;
let buildingA: string;
let buildingB: string;

const base = () => `/organizations/${orgA.id}/client-accounts`;

/** A Person invited to the account joins it as a Member; returns their session. */
async function joinAccount(inviter: string, email: string) {
  const invited = await c.post(`${base()}/${accountId}/invitations`, { email }, inviter);
  expect(invited.statusCode).toBe(201);
  const accepted = await c.post("/invitations/accept", {
    token: c.tokenFor(email),
    name: email.split("@")[0],
    password: PASSWORD,
  });
  expect(accepted.statusCode).toBe(201);
  return {
    personId: (accepted.json() as { personId: string }).personId,
    cookie: await c.signIn(email),
  };
}

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).cookie;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).cookie;
  const [viewerRole] = await handle.db
    .insert(roles)
    .values({ organizationId: orgA.id, name: "Viewer", permissions: ["client_accounts.view"] })
    .returning();
  viewer = (await c.onboard(orgA, "viewer@example.com", viewerRole!.id)).cookie;

  const building = { name: "Torre Mirador", type: "office", timeZone: "UTC" };
  buildingA = (
    (await c.post(`/organizations/${orgA.id}/buildings`, building, admin)).json() as { id: string }
  ).id;
  buildingB = (
    (await c.post(`/organizations/${orgB.id}/buildings`, building, adminB)).json() as { id: string }
  ).id;

  const created = await c.post(base(), { name: "Acme", kind: "company" }, admin);
  expect(created.statusCode).toBe(201);
  accountId = (created.json() as { id: string }).id;
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("creates, lists and reads accounts, rejecting a duplicate name and an unknown kind", async () => {
  expect((await c.get(base(), admin)).json()).toMatchObject([{ name: "Acme", kind: "company" }]);
  expect((await c.post(base(), { name: "Acme", kind: "company" }, admin)).statusCode).toBe(409);
  expect((await c.post(base(), { name: "X", kind: "castle" }, admin)).statusCode).toBe(400);
  expect((await c.get(`${base()}/${accountId}`, admin)).json()).toMatchObject({
    name: "Acme",
    buildings: [],
    members: [],
  });
});

it("lets a read-only role look but not change", async () => {
  expect((await c.get(base(), viewer)).statusCode).toBe(200);
  expect((await c.post(base(), { name: "Nope", kind: "company" }, viewer)).statusCode).toBe(403);
});

it("links the account to buildings of its own Organization, replacing the set", async () => {
  const linked = await c.put(
    `${base()}/${accountId}/buildings`,
    { buildingIds: [buildingA] },
    admin,
  );
  expect(linked.statusCode).toBe(200);
  expect(linked.json()).toMatchObject({ buildings: [{ id: buildingA }] });
  const cleared = await c.put(`${base()}/${accountId}/buildings`, { buildingIds: [] }, admin);
  expect((cleared.json() as { buildings: unknown[] }).buildings).toEqual([]);
});

it("refuses a building of another Organization, in the API and in the schema", async () => {
  const res = await c.put(`${base()}/${accountId}/buildings`, { buildingIds: [buildingB] }, admin);
  expect(res.statusCode).toBe(404);
  await expect(
    handle.db
      .insert(clientAccountBuildings)
      .values({ organizationId: orgA.id, clientAccountId: accountId, buildingId: buildingB }),
  ).rejects.toThrow();
  const [row] = await handle.db.select().from(buildings).where(eq(buildings.id, buildingB));
  expect(row?.organizationId).toBe(orgB.id);
});

it("hides an account from other Organizations", async () => {
  expect(
    (await c.get(`/organizations/${orgB.id}/client-accounts/${accountId}`, adminB)).statusCode,
  ).toBe(404);
  expect((await c.get(`${base()}/${accountId}`, adminB)).statusCode).toBe(403);
});

it("brings Members in by invitation and lets the Account Owner invite more", async () => {
  const first = await joinAccount(admin, "first@example.com");
  expect(
    (await c.put(`${base()}/${accountId}/owner`, { personId: first.personId }, admin)).statusCode,
  ).toBe(200);

  // The owner has no Organization role yet can invite into their own account.
  const second = await joinAccount(first.cookie, "second@example.com");
  const detail = (await c.get(`${base()}/${accountId}`, admin)).json() as {
    members: { personId: string; role: string }[];
  };
  expect(detail.members).toHaveLength(2);
  expect(detail.members.find((m) => m.personId === first.personId)?.role).toBe("owner");

  // A plain Member cannot invite or remove.
  expect(
    (
      await c.post(
        `${base()}/${accountId}/invitations`,
        { email: "third@example.com" },
        second.cookie,
      )
    ).statusCode,
  ).toBe(403);
  expect(
    (await c.del(`${base()}/${accountId}/members/${first.personId}`, second.cookie)).statusCode,
  ).toBe(403);
  // …and has no way into the Organization's data.
  expect((await c.get(base(), second.cookie)).statusCode).toBe(403);
});

it("keeps exactly one Account Owner and protects them from removal", async () => {
  const members = (await c.get(`${base()}/${accountId}`, admin)).json() as {
    members: { personId: string; role: string }[];
  };
  const owner = members.members.find((m) => m.role === "owner")!;
  const other = members.members.find((m) => m.role === "member")!;

  expect((await c.del(`${base()}/${accountId}/members/${owner.personId}`, admin)).statusCode).toBe(
    409,
  );
  await expect(
    handle.db.insert(clientAccountMembers).values({
      organizationId: orgA.id,
      clientAccountId: accountId,
      personId: other.personId,
      role: "owner",
    }),
  ).rejects.toThrow();

  expect(
    (await c.put(`${base()}/${accountId}/owner`, { personId: other.personId }, admin)).statusCode,
  ).toBe(200);
  const after = await handle.db
    .select()
    .from(clientAccountMembers)
    .where(
      and(
        eq(clientAccountMembers.clientAccountId, accountId),
        eq(clientAccountMembers.role, "owner"),
      ),
    );
  expect(after.map((m) => m.personId)).toEqual([other.personId]);

  expect((await c.del(`${base()}/${accountId}/members/${owner.personId}`, admin)).statusCode).toBe(
    204,
  );
  expect(
    (await c.put(`${base()}/${accountId}/owner`, { personId: owner.personId }, admin)).statusCode,
  ).toBe(400);
});

it("refuses to invite someone who is already a Member", async () => {
  const res = await c.post(
    `${base()}/${accountId}/invitations`,
    { email: "second@example.com" },
    admin,
  );
  expect(res.statusCode).toBe(409);
});

it("audits every change with references only", async () => {
  const actions = (
    await handle.db.select().from(auditRecords).where(eq(auditRecords.organizationId, orgA.id))
  ).map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "client_account.created",
      "client_account.buildings_changed",
      "client_account.owner_changed",
      "client_account.member_removed",
      "invitation.created",
      "invitation.accepted",
    ]),
  );
});

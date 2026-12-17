import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { accounts, auditRecords, clientAccountMembers, people, roles } from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminPersonId: string;
let adminB: string;
let accountId: string;

const base = () => `/organizations/${orgA.id}`;
const dsr = () => `${base()}/data-subject-requests`;

async function newMember(email: string, orgId = orgA.id, cookie = admin, acct = accountId) {
  await c.post(`/organizations/${orgId}/client-accounts/${acct}/invitations`, { email }, cookie);
  const res = await c.post("/invitations/accept", {
    token: c.tokenFor(email),
    name: email.split("@")[0],
    password: PASSWORD,
  });
  const personId = (res.json() as { personId: string }).personId;
  return { personId, cookie: await c.signIn(email) };
}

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
  accountId = (
    (
      await c.post(`${base()}/client-accounts`, { name: "Acme", kind: "company" }, admin)
    ).json() as { id: string }
  ).id;
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("lets staff and Members file, and nobody else", async () => {
  const member = await newMember("ana@example.com");
  expect((await c.post(dsr(), { type: "access" }, member.cookie)).statusCode).toBe(201);
  expect((await c.post(dsr(), { type: "correction" }, member.cookie)).statusCode).toBe(400);
  expect(
    (await c.post(dsr(), { type: "correction", details: "My name is Ana M." }, member.cookie))
      .statusCode,
  ).toBe(201);
  expect((await c.post(dsr(), { type: "delete-me" }, member.cookie)).statusCode).toBe(400);
  expect((await c.post(dsr(), { type: "access" }, adminB)).statusCode).toBe(403);
  expect((await c.get("/me/data-subject-requests", member.cookie)).json()).toHaveLength(2);
});

it("shows the queue only to people with the permission", async () => {
  const member = await newMember("bo@example.com");
  expect((await c.get(dsr(), member.cookie)).statusCode).toBe(403);
  expect((await c.get(`${dsr()}?status=pending`, admin)).json()).toHaveLength(2);
  expect((await c.get(dsr(), adminB)).statusCode).toBe(403);
});

it("exports what the Organization holds about the Person", async () => {
  const member = await newMember("cy@example.com");
  const filed = (await c.post(dsr(), { type: "export" }, member.cookie)).json() as { id: string };
  const file = await c.get(`${dsr()}/${filed.id}/export`, admin);
  expect(file.statusCode).toBe(200);
  expect(file.json()).toMatchObject({
    person: { email: "cy@example.com" },
    clientAccountMemberships: [{ clientAccount: "Acme", role: "member" }],
  });
  // Only access and export requests produce a file.
  const other = (
    await c.post(dsr(), { type: "objection", details: "No marketing" }, member.cookie)
  ).json() as { id: string };
  expect((await c.get(`${dsr()}/${other.id}/export`, admin)).statusCode).toBe(400);
  expect(
    (await c.get(`/organizations/${orgB.id}/data-subject-requests/${filed.id}/export`, adminB))
      .statusCode,
  ).toBe(404);
});

it("resolves a request once, with a reason when rejecting", async () => {
  const member = await newMember("di@example.com");
  const filed = (
    await c.post(dsr(), { type: "objection", details: "Stop" }, member.cookie)
  ).json() as { id: string };
  expect((await c.post(`${dsr()}/${filed.id}/reject`, {}, admin)).statusCode).toBe(400);
  expect((await c.post(`${dsr()}/${filed.id}/complete`, { note: "Done" }, admin)).statusCode).toBe(
    200,
  );
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).statusCode).toBe(409);
  expect((await c.post(`${dsr()}/${filed.id}/reject`, { note: "no" }, admin)).statusCode).toBe(409);
  const mine = (await c.get("/me/data-subject-requests", member.cookie)).json() as {
    status: string;
    resolutionNote: string;
  }[];
  expect(mine[0]).toMatchObject({ status: "completed", resolutionNote: "Done" });
});

it("erases a Member: detaches and anonymises, keeping the rows other data depends on", async () => {
  const member = await newMember("ed@example.com");
  const filed = (await c.post(dsr(), { type: "deletion" }, member.cookie)).json() as { id: string };
  const done = await c.post(`${dsr()}/${filed.id}/complete`, {}, admin);
  expect(done.json()).toEqual({ anonymised: true });

  const [row] = await handle.db.select().from(people).where(eq(people.id, member.personId));
  expect(row).toMatchObject({
    name: "Anonymised",
    email: `anonymised-${member.personId}@anonymised.invalid`,
  });
  expect(
    await handle.db.select().from(accounts).where(eq(accounts.userId, member.personId)),
  ).toEqual([]);
  expect(
    await handle.db
      .select()
      .from(clientAccountMembers)
      .where(eq(clientAccountMembers.personId, member.personId)),
  ).toEqual([]);
  // They can no longer sign in.
  expect(
    (await c.post("/api/auth/sign-in/email", { email: "ed@example.com", password: PASSWORD }))
      .statusCode,
  ).not.toBe(200);
  // The request itself survives as evidence.
  expect((await c.get(`${dsr()}?status=completed`, admin)).json()).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: filed.id })]),
  );
});

it("keeps the identity when the Person still belongs to another Organization", async () => {
  const accountB = (
    (
      await c.post(
        `/organizations/${orgB.id}/client-accounts`,
        { name: "Beta Co", kind: "company" },
        adminB,
      )
    ).json() as { id: string }
  ).id;
  const member = await newMember("flo@example.com");
  await c.post(
    `/organizations/${orgB.id}/client-accounts/${accountB}/invitations`,
    { email: "flo@example.com" },
    adminB,
  );
  const joined = await c.post(
    "/invitations/join",
    { token: c.tokenFor("flo@example.com") },
    member.cookie,
  );
  expect(joined.statusCode).toBe(201);

  const filed = (await c.post(dsr(), { type: "deletion" }, member.cookie)).json() as { id: string };
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).json()).toEqual({
    anonymised: false,
  });
  const [row] = await handle.db.select().from(people).where(eq(people.id, member.personId));
  expect(row?.email).toBe("flo@example.com");
});

it("refuses to erase an Account Owner or the last Administrator", async () => {
  const owner = await newMember("gus@example.com");
  await c.put(`${base()}/client-accounts/${accountId}/owner`, { personId: owner.personId }, admin);
  const filed = (await c.post(dsr(), { type: "deletion" }, owner.cookie)).json() as { id: string };
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).statusCode).toBe(409);

  const [role] = await handle.db.select().from(roles).where(eq(roles.organizationId, orgA.id));
  expect(role?.isBase).toBe(true);
  const own = (await c.post(dsr(), { type: "deletion" }, admin)).json() as { id: string };
  expect((await c.post(`${dsr()}/${own.id}/complete`, {}, admin)).statusCode).toBe(409);
  expect(adminPersonId).toBeTruthy();
});

it("audits every step without personal data", async () => {
  const records = await handle.db
    .select()
    .from(auditRecords)
    .where(eq(auditRecords.organizationId, orgA.id));
  const actions = records.map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "data_subject_request.filed",
      "data_subject_request.exported",
      "data_subject_request.completed",
    ]),
  );
  expect(JSON.stringify(records.filter((r) => r.action.startsWith("data_subject")))).not.toContain(
    "@",
  );
});

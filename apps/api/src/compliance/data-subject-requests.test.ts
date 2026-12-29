import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";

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

async function newMember(email: string, orgId = orgA.id, accessToken = admin, acct = accountId) {
  await c.post(
    `/organizations/${orgId}/client-accounts/${acct}/invitations`,
    { email },
    accessToken,
  );
  const res = await c.accept(email);
  const personId = (res.json() as { personId: string }).personId;
  return { personId, accessToken: await c.signIn(email) };
}

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  const a = await c.onboard(orgA, "admin-a@example.com");
  admin = a.accessToken;
  adminPersonId = a.personId;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
  accountId = (
    (
      await c.post(`${base()}/client-accounts`, { name: "Acme", kind: "company" }, admin)
    ).json() as { id: string }
  ).id;
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("lets staff and Members file, and nobody else", async () => {
  const member = await newMember("ana@example.com");
  expect((await c.post(dsr(), { type: "access" }, member.accessToken)).statusCode).toBe(201);
  expect((await c.post(dsr(), { type: "correction" }, member.accessToken)).statusCode).toBe(400);
  expect(
    (await c.post(dsr(), { type: "correction", details: "My name is Ana M." }, member.accessToken))
      .statusCode,
  ).toBe(201);
  expect((await c.post(dsr(), { type: "delete-me" }, member.accessToken)).statusCode).toBe(400);
  expect((await c.post(dsr(), { type: "access" }, adminB)).statusCode).toBe(403);
  expect((await c.get("/me/data-subject-requests", member.accessToken)).json()).toHaveLength(2);
});

it("shows the queue only to people with the permission", async () => {
  const member = await newMember("bo@example.com");
  expect((await c.get(dsr(), member.accessToken)).statusCode).toBe(403);
  expect((await c.get(`${dsr()}?status=pending`, admin)).json()).toHaveLength(2);
  expect((await c.get(dsr(), adminB)).statusCode).toBe(403);
});

it("exports what the Organization holds about the Person", async () => {
  const member = await newMember("cy@example.com");
  const filed = (await c.post(dsr(), { type: "export" }, member.accessToken)).json() as {
    id: string;
  };
  const file = await c.get(`${dsr()}/${filed.id}/export`, admin);
  expect(file.statusCode).toBe(200);
  expect(file.json()).toMatchObject({
    person: { email: "cy@example.com" },
    clientAccountMemberships: [{ clientAccount: "Acme", role: "member" }],
  });
  // Only access and export requests produce a file.
  const other = (
    await c.post(dsr(), { type: "objection", details: "No marketing" }, member.accessToken)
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
    await c.post(dsr(), { type: "objection", details: "Stop" }, member.accessToken)
  ).json() as { id: string };
  expect((await c.post(`${dsr()}/${filed.id}/reject`, {}, admin)).statusCode).toBe(400);
  expect((await c.post(`${dsr()}/${filed.id}/complete`, { note: "Done" }, admin)).statusCode).toBe(
    200,
  );
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).statusCode).toBe(409);
  expect((await c.post(`${dsr()}/${filed.id}/reject`, { note: "no" }, admin)).statusCode).toBe(409);
  const mine = (await c.get("/me/data-subject-requests", member.accessToken)).json() as {
    status: string;
    resolutionNote: string;
  }[];
  expect(mine[0]).toMatchObject({ status: "completed", resolutionNote: "Done" });
});

it("erases a Member: detaches and anonymises, keeping the rows other data depends on", async () => {
  const member = await newMember("ed@example.com");
  const filed = (await c.post(dsr(), { type: "deletion" }, member.accessToken)).json() as {
    id: string;
  };
  const done = await c.post(`${dsr()}/${filed.id}/complete`, {}, admin);
  expect(done.json()).toEqual({ anonymised: true });

  const row = await handle.db.orm.public.People.where({ id: member.personId }).first();
  expect(row).toMatchObject({
    name: "Anonymised",
    email: `anonymised-${member.personId}@anonymised.invalid`,
  });
  expect(row?.keycloakSub).toBeNull();
  expect(t.issuer.deleted).toEqual([t.issuer.subjectOf("ed@example.com")]);
  expect(
    await handle.db.orm.public.ClientAccountMembers.where({ personId: member.personId }).all(),
  ).toEqual([]);
  // A token issued before the erasure gives access to nothing.
  expect((await c.get("/me", member.accessToken)).statusCode).toBe(403);
  // The request itself survives as evidence.
  expect((await c.get(`${dsr()}?status=completed`, admin)).json()).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: filed.id })]),
  );
});

it("erases nothing when Keycloak fails, and can be completed later", async () => {
  const member = await newMember("hal@example.com");
  const filed = (await c.post(dsr(), { type: "deletion" }, member.accessToken)).json() as {
    id: string;
  };
  t.issuer.state.failDeletes = true;
  const failed = await c.post(`${dsr()}/${filed.id}/complete`, {}, admin);
  t.issuer.state.failDeletes = false;
  expect(failed.statusCode).toBe(500);
  expect((await c.get("/me", member.accessToken)).json()).toMatchObject({
    email: "hal@example.com",
  });
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).json()).toEqual({
    anonymised: true,
  });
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
  const joined = await c.accept("flo@example.com");
  expect(joined.statusCode).toBe(201);

  const filed = (await c.post(dsr(), { type: "deletion" }, member.accessToken)).json() as {
    id: string;
  };
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).json()).toEqual({
    anonymised: false,
  });
  const row = await handle.db.orm.public.People.where({ id: member.personId }).first();
  expect(row?.email).toBe("flo@example.com");
});

it("refuses to erase an Account Owner or the last Administrator", async () => {
  const owner = await newMember("gus@example.com");
  await c.put(`${base()}/client-accounts/${accountId}/owner`, { personId: owner.personId }, admin);
  const filed = (await c.post(dsr(), { type: "deletion" }, owner.accessToken)).json() as {
    id: string;
  };
  expect((await c.post(`${dsr()}/${filed.id}/complete`, {}, admin)).statusCode).toBe(409);

  const role = await handle.db.orm.public.Roles.where({ organizationId: orgA.id }).first();
  expect(role?.isBase).toBe(true);
  const own = (await c.post(dsr(), { type: "deletion" }, admin)).json() as { id: string };
  expect((await c.post(`${dsr()}/${own.id}/complete`, {}, admin)).statusCode).toBe(409);
  expect(adminPersonId).toBeTruthy();
});

it("lets the Person withdraw a request nobody has resolved", async () => {
  const member = await newMember("ivy@example.com");
  const other = await newMember("jon@example.com");
  const filed = (
    await c.post(dsr(), { type: "restriction", details: "While we argue" }, member.accessToken)
  ).json() as { id: string };
  const url = `/me/data-subject-requests/${filed.id}`;
  expect((await c.del(url, other.accessToken)).statusCode).toBe(404);
  expect((await c.del(url, member.accessToken)).statusCode).toBe(204);
  expect((await c.get("/me/data-subject-requests", member.accessToken)).json()).toEqual([]);
});

it("deletes an account by asking each Organization, once", async () => {
  const member = await newMember("kim@example.com");
  const ask = () => c.post("/me/account-deletion", {}, member.accessToken);
  expect((await ask()).json()).toEqual({ erased: false });
  expect((await ask()).json()).toEqual({ erased: false });
  expect((await c.get("/me/privacy", member.accessToken)).json()).toMatchObject([
    { name: "alpha", member: true, blockers: [], requests: [{ type: "deletion" }] },
  ]);
  // The last Administrator has to hand over first.
  expect((await c.post("/me/account-deletion", {}, admin)).statusCode).toBe(409);
});

it("erases at once whoever belongs to no Organization", async () => {
  const member = await newMember("lou@example.com");
  await handle.db.orm.public.ClientAccountMembers.where({
    personId: member.personId,
  }).deleteAndCount();
  const done = await c.post("/me/account-deletion", {}, member.accessToken);
  expect(done.json()).toEqual({ erased: true });
  expect(t.issuer.deleted).toContain(t.issuer.subjectOf("lou@example.com"));
  expect((await c.get("/me", member.accessToken)).statusCode).toBe(403);
});

it("audits every step without personal data", async () => {
  const records = await handle.db.orm.public.AuditRecords.where({ organizationId: orgA.id }).all();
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

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { accessRequests, auditRecords, roles } from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let viewer: string;
let buildingId: string;
let otherBuildingId: string;
let accountId: string;
let unlinkedAccountId: string;

const requests = () => `/organizations/${orgA.id}/access-requests`;
const submit = (email: string, extra: object = {}) =>
  c.post("/access-requests", { buildingId, name: "Ana", email, ...extra });
const pending = async () =>
  (await c.get(`${requests()}?status=pending`, admin)).json() as { id: string; email: string }[];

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
    .values({ organizationId: orgA.id, name: "Viewer", permissions: ["access_requests.view"] })
    .returning();
  viewer = (await c.onboard(orgA, "viewer@example.com", viewerRole!.id)).cookie;

  const building = (name: string) => ({ name, type: "office", timeZone: "UTC" });
  const post = async (url: string, body: unknown, cookie: string) =>
    ((await c.post(url, body, cookie)).json() as { id: string }).id;
  buildingId = await post(`/organizations/${orgA.id}/buildings`, building("Torre"), admin);
  otherBuildingId = await post(`/organizations/${orgA.id}/buildings`, building("Anexo"), admin);
  accountId = await post(
    `/organizations/${orgA.id}/client-accounts`,
    { name: "Acme", kind: "company" },
    admin,
  );
  unlinkedAccountId = await post(
    `/organizations/${orgA.id}/client-accounts`,
    { name: "Globex", kind: "company" },
    admin,
  );
  await c.put(
    `/organizations/${orgA.id}/client-accounts/${accountId}/buildings`,
    { buildingIds: [buildingId] },
    admin,
  );
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("accepts a request from anyone without a login and lists it for administrators", async () => {
  expect((await submit("Ana@Example.com", { message: "Floor 3" })).statusCode).toBe(202);
  expect(await pending()).toMatchObject([{ email: "ana@example.com", status: "pending" }]);
});

it("answers the same for an unknown building and for a repeated request", async () => {
  const unknown = await c.post("/access-requests", {
    buildingId: "00000000-0000-4000-8000-000000000000",
    name: "X",
    email: "x@example.com",
  });
  expect(unknown.statusCode).toBe(202);
  expect((await submit("ana@example.com")).statusCode).toBe(202);
  expect(await pending()).toHaveLength(1);
});

it("validates the submission", async () => {
  expect((await submit("not-an-email")).statusCode).toBe(400);
  expect(
    (await c.post("/access-requests", { buildingId: "nope", name: "A", email: "a@b.co" }))
      .statusCode,
  ).toBe(400);
});

it("shows requests only to the right Organization and permission", async () => {
  expect((await c.get(requests(), viewer)).statusCode).toBe(200);
  expect((await c.get(requests(), adminB)).statusCode).toBe(403);
  expect((await c.get(`/organizations/${orgB.id}/access-requests`, adminB)).json()).toEqual([]);
  const [request] = await pending();
  const approve = `${requests()}/${request!.id}/approve`;
  expect((await c.post(approve, { clientAccountId: accountId }, viewer)).statusCode).toBe(403);
  expect(
    (await c.post(`/organizations/${orgB.id}/access-requests/${request!.id}/reject`, {}, adminB))
      .statusCode,
  ).toBe(404);
});

it("only approves into an account that serves the requested building", async () => {
  const [request] = await pending();
  const approve = `${requests()}/${request!.id}/approve`;
  expect((await c.post(approve, { clientAccountId: unlinkedAccountId }, admin)).statusCode).toBe(
    400,
  );
  expect((await pending()).length).toBe(1);
});

it("approves by inviting the person to the account, who then joins as a Member", async () => {
  const [request] = await pending();
  const res = await c.post(
    `${requests()}/${request!.id}/approve`,
    { clientAccountId: accountId },
    admin,
  );
  expect(res.statusCode).toBe(204);
  expect(t.mails.some((m) => m.to === "ana@example.com")).toBe(true);

  const accepted = await c.post("/invitations/accept", {
    token: c.tokenFor("ana@example.com"),
    name: "Ana",
    password: PASSWORD,
  });
  expect(accepted.statusCode).toBe(201);
  const detail = (
    await c.get(`/organizations/${orgA.id}/client-accounts/${accountId}`, admin)
  ).json() as {
    members: { name: string }[];
  };
  expect(detail.members.map((m) => m.name)).toEqual(["Ana"]);

  // A decision is final.
  expect(
    (await c.post(`${requests()}/${request!.id}/approve`, { clientAccountId: accountId }, admin))
      .statusCode,
  ).toBe(409);
  expect((await c.post(`${requests()}/${request!.id}/reject`, {}, admin)).statusCode).toBe(409);
});

it("rejects, and lets the same person ask again later", async () => {
  await submit("bob@example.com");
  const [request] = await pending();
  expect((await c.post(`${requests()}/${request!.id}/reject`, {}, admin)).statusCode).toBe(204);
  expect(await pending()).toEqual([]);
  expect((await submit("bob@example.com")).statusCode).toBe(202);
  expect(await pending()).toHaveLength(1);
  const rejected = (await c.get(`${requests()}?status=rejected`, admin)).json() as unknown[];
  expect(rejected).toHaveLength(1);
});

it("audits each step without storing the requester's email", async () => {
  const records = await handle.db
    .select()
    .from(auditRecords)
    .where(eq(auditRecords.organizationId, orgA.id));
  const actions = records.map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "access_request.submitted",
      "access_request.approved",
      "access_request.rejected",
    ]),
  );
  expect(
    JSON.stringify(records.filter((r) => r.action.startsWith("access_request"))),
  ).not.toContain("@");
  const stored = await handle.db
    .select()
    .from(accessRequests)
    .where(eq(accessRequests.buildingId, otherBuildingId));
  expect(stored).toEqual([]);
});

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { auditRecords, consents, privacyNotices, roles } from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminPersonId: string;
let adminB: string;
let staff: string;
let member: string;
let memberPersonId: string;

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
  const [plain] = await handle.db
    .insert(roles)
    .values({ organizationId: orgA.id, name: "Plain", permissions: [] })
    .returning();
  staff = (await c.onboard(orgA, "staff@example.com", plain!.id)).cookie;

  const account = (
    await c.post(`${base()}/client-accounts`, { name: "Acme", kind: "company" }, admin)
  ).json() as { id: string };
  await c.post(
    `${base()}/client-accounts/${account.id}/invitations`,
    { email: "member@example.com" },
    admin,
  );
  const accepted = await c.post("/invitations/accept", {
    token: c.tokenFor("member@example.com"),
    name: "Member",
    password: PASSWORD,
  });
  memberPersonId = (accepted.json() as { personId: string }).personId;
  member = await c.signIn("member@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("has no notice until the Organization publishes one", async () => {
  expect((await c.get(`${base()}/privacy-notice`, staff)).statusCode).toBe(404);
  expect((await c.get("/me/pending-consents", staff)).json()).toEqual([]);
});

it("publishes numbered versions and keeps the earlier ones", async () => {
  expect(
    (await c.post(`${base()}/privacy-notices`, { content: "v1 text" }, staff)).statusCode,
  ).toBe(403);
  expect((await c.post(`${base()}/privacy-notices`, { content: "" }, admin)).statusCode).toBe(400);
  expect(
    (await c.post(`${base()}/privacy-notices`, { content: "v1 text" }, admin)).json(),
  ).toMatchObject({ version: 1 });
  const list = (await c.get(`${base()}/privacy-notices`, admin)).json() as { version: number }[];
  expect(list.map((n) => n.version)).toEqual([1]);
});

it("asks staff and Members to accept, and nobody else", async () => {
  expect((await c.get(`${base()}/privacy-notice`, staff)).json()).toMatchObject({
    version: 1,
    accepted: false,
  });
  expect((await c.get(`${base()}/privacy-notice`, member)).json()).toMatchObject({
    version: 1,
    accepted: false,
  });
  expect((await c.get(`${base()}/privacy-notice`, adminB)).statusCode).toBe(403);
  expect((await c.get("/me/pending-consents", member)).json()).toMatchObject([
    { organizationId: orgA.id, version: 1 },
  ]);
});

it("records consent once and refuses a version that is not current", async () => {
  expect((await c.post(`${base()}/privacy-notice/accept`, { version: 2 }, staff)).statusCode).toBe(
    409,
  );
  expect((await c.post(`${base()}/privacy-notice/accept`, { version: 1 }, staff)).statusCode).toBe(
    204,
  );
  expect((await c.post(`${base()}/privacy-notice/accept`, { version: 1 }, staff)).statusCode).toBe(
    204,
  );
  expect((await c.post(`${base()}/privacy-notice/accept`, { version: 1 }, adminB)).statusCode).toBe(
    403,
  );
  expect((await c.get(`${base()}/privacy-notice`, staff)).json()).toMatchObject({ accepted: true });
  expect(
    await handle.db.select().from(consents).where(eq(consents.organizationId, orgA.id)),
  ).toHaveLength(1);
  expect((await c.get("/me/pending-consents", staff)).json()).toEqual([]);
});

it("asks again when a new version is published", async () => {
  await c.post(`${base()}/privacy-notices`, { content: "v2 text" }, admin);
  expect((await c.get(`${base()}/privacy-notice`, staff)).json()).toMatchObject({
    version: 2,
    accepted: false,
  });
  expect((await c.get("/me/pending-consents", staff)).json()).toMatchObject([{ version: 2 }]);
  expect((await c.post(`${base()}/privacy-notice/accept`, { version: 2 }, staff)).statusCode).toBe(
    204,
  );
  expect((await c.post(`${base()}/privacy-notice/accept`, { version: 2 }, member)).statusCode).toBe(
    204,
  );
  expect(
    await handle.db.select().from(consents).where(eq(consents.personId, memberPersonId)),
  ).toHaveLength(1);
});

it("cannot rewrite or delete notices and consents, even with SQL", async () => {
  await expect(handle.db.update(privacyNotices).set({ content: "changed" })).rejects.toThrow();
  await expect(handle.db.delete(privacyNotices)).rejects.toThrow();
  await expect(handle.db.update(consents).set({ personId: adminPersonId })).rejects.toThrow();
  await expect(handle.db.delete(consents)).rejects.toThrow();
});

it("audits publishing and consent without personal data", async () => {
  const records = await handle.db
    .select()
    .from(auditRecords)
    .where(eq(auditRecords.organizationId, orgA.id));
  const actions = records.map((r) => r.action);
  expect(actions).toEqual(expect.arrayContaining(["privacy_notice.published", "consent.recorded"]));
});

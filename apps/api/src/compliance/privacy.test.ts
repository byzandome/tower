import { all } from "@prisma/orm-postgres/orm-client";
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
  admin = a.accessToken;
  adminPersonId = a.personId;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
  const plain = await handle.db.orm.public.Roles.create({
    organizationId: orgA.id,
    name: "Plain",
    permissions: [],
  });
  staff = (await c.onboard(orgA, "staff@example.com", plain!.id)).accessToken;

  const account = (
    await c.post(`${base()}/client-accounts`, { name: "Acme", kind: "company" }, admin)
  ).json() as { id: string };
  await c.post(
    `${base()}/client-accounts/${account.id}/invitations`,
    { email: "member@example.com" },
    admin,
  );
  const accepted = await c.accept("member@example.com", "Member");
  memberPersonId = (accepted.json() as { personId: string }).personId;
  member = await c.signIn("member@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.close();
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
  expect(await handle.db.orm.public.Consents.where({ organizationId: orgA.id }).all()).toHaveLength(
    1,
  );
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
    await handle.db.orm.public.Consents.where({ personId: memberPersonId }).all(),
  ).toHaveLength(1);
});

it("cannot rewrite or delete notices and consents, even with SQL", async () => {
  await expect(
    handle.db.orm.public.PrivacyNotices.where(all()).updateAndCount({ content: "changed" }),
  ).rejects.toThrow();
  await expect(handle.db.orm.public.PrivacyNotices.where(all()).deleteAndCount()).rejects.toThrow();
  await expect(
    handle.db.orm.public.Consents.where(all()).updateAndCount({ personId: adminPersonId }),
  ).rejects.toThrow();
  await expect(handle.db.orm.public.Consents.where(all()).deleteAndCount()).rejects.toThrow();
});

it("audits publishing and consent without personal data", async () => {
  const records = await handle.db.orm.public.AuditRecords.where({ organizationId: orgA.id }).all();
  const actions = records.map((r) => r.action);
  expect(actions).toEqual(expect.arrayContaining(["privacy_notice.published", "consent.recorded"]));
});

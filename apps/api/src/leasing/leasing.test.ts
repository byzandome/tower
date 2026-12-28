import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { LeasesService } from "./leases.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let concierge: string;
let olga: string;
let tino: string;
let buildingId: string;
let otherBuildingId: string;
let olgaAccount: string;
let rented: string;
let sold: string;
let poolId: string;

interface Lease {
  id: string;
  state: string;
  landlord: { id: string } | null;
  lessee: { id: string; name: string };
  rentCents: number | null;
  endedOn: string | null;
}

const base = () => `/organizations/${orgA.id}`;
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const terms = { kind: "primary_home", rentCents: 95_000, depositCents: 95_000 };
const id = (res: { json(): unknown }) => (res.json() as { id: string }).id;
const lease = (unitId: string, body: object, token: string) =>
  c.post(`${base()}/units/${unitId}/leases`, { ...terms, ...body }, token);
const buildingsOf = async (accountId: string) =>
  (
    (await c.get(`${base()}/client-accounts/${accountId}`, admin)).json() as {
      buildings: { id: string }[];
    }
  ).buildings.map((b) => b.id);
const unit = async (name: string) =>
  id(await c.post(`${base()}/units`, { buildingId, name, kind: "home" }, admin));

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).accessToken;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
  const role = await handle.db.orm.public.Roles.create({
    organizationId: orgA.id,
    name: "Concierge",
    permissions: ["units.view", "leases.view"],
  });
  concierge = (await c.onboard(orgA, "concierge@example.com", role.id)).accessToken;

  const building = { type: "residential", timeZone: "UTC" };
  buildingId = id(
    await c.post(`${base()}/buildings`, { ...building, name: "Residencial Sol" }, admin),
  );
  otherBuildingId = id(
    await c.post(`${base()}/buildings`, { ...building, name: "Residencial Luna" }, admin),
  );
  await c.put(
    `${base()}/buildings/${buildingId}/opening-hours`,
    {
      days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opensAt: "00:00", closesAt: "23:59" })),
    },
    admin,
  );
  const pool = id(
    await c.post(
      `${base()}/services`,
      {
        buildingId,
        name: "Paddle court",
        reservable: true,
        requestable: false,
        booking: {
          slotMinutes: 60,
          minSlots: 1,
          maxSlots: 2,
          advanceDays: 30,
          leadMinutes: 0,
          bufferMinutes: 0,
        },
      },
      admin,
    ),
  );
  poolId = id(
    await c.post(`${base()}/services/${pool}/resources`, { name: "Court", capacity: 1 }, admin),
  );

  // Olga buys a home: her account, with her as its Account Owner.
  olgaAccount = id(
    await c.post(`${base()}/client-accounts`, { name: "Olga", kind: "residential_unit" }, admin),
  );
  await c.post(
    `${base()}/client-accounts/${olgaAccount}/invitations`,
    { email: "olga@example.com" },
    admin,
  );
  const joined = (await c.accept("olga@example.com", "Olga")).json() as { personId: string };
  await c.put(
    `${base()}/client-accounts/${olgaAccount}/owner`,
    { personId: joined.personId },
    admin,
  );
  olga = await c.signIn("olga@example.com");
  rented = await unit("1A");
  sold = await unit("2B");
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("keeps the units of a building, with their name and cadastral reference unique", async () => {
  const input = {
    buildingId,
    name: "P-12",
    kind: "parking",
    cadastralReference: "9872023VH5797S0001WX",
  };
  const created = await c.post(`${base()}/units`, input, admin);
  expect(created.statusCode).toBe(201);
  expect(created.json()).toMatchObject({ name: "P-12", ownerAccount: null });
  expect((await c.post(`${base()}/units`, input, admin)).statusCode).toBe(409);
  expect((await c.post(`${base()}/units`, { ...input, name: "P-13" }, admin)).statusCode).toBe(409);
  const bad = { ...input, name: "P-14", cadastralReference: "123" };
  expect((await c.post(`${base()}/units`, bad, admin)).statusCode).toBe(400);

  const floorId = id(
    await c.post(`${base()}/buildings/${otherBuildingId}/floors`, { name: "1", level: 1 }, admin),
  );
  const elsewhere = { buildingId, name: "1Z", kind: "home", floorId };
  expect((await c.post(`${base()}/units`, elsewhere, admin)).statusCode).toBe(400);

  expect((await c.post(`${base()}/units`, input, concierge)).statusCode).toBe(403);
  expect((await c.get(`${base()}/units/${rented}`, adminB)).statusCode).toBe(403);
  expect((await c.get(`/organizations/${orgB.id}/units/${rented}`, adminB)).statusCode).toBe(404);
});

it("sells a unit: its owner sees it and may use the building", async () => {
  const res = await c.put(`${base()}/units/${sold}/owner`, { ownerAccountId: olgaAccount }, admin);
  expect(res.json()).toMatchObject({ ownerAccount: { id: olgaAccount } });
  expect((await c.get("/me/units", olga)).json()).toMatchObject([{ id: sold, name: "2B" }]);
  expect(await buildingsOf(olgaAccount)).toEqual([buildingId]);
});

it("leases a home of the organization to a new lessee, who administers their account", async () => {
  const lessee = { name: "Tino", email: "tino@example.com" };
  const res = await lease(rented, { startsOn: day(-30), lessee }, admin);
  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({
    state: "in_force",
    landlord: null,
    lessee: { name: "Tino (Residencial Sol, 1A)" },
    rentCents: 95_000,
  });
  expect((await c.accept("tino@example.com", "Tino")).statusCode).toBe(201);
  tino = await c.signIn("tino@example.com");
  expect((await c.get("/me/leases", tino)).json()).toMatchObject([
    { as: "lessee", rentCents: 95_000 },
  ]);
  // Being the Account Owner, he can bring in whoever lives with him.
  const { lessee: account, id: leaseId } = res.json() as Lease;
  const invite = await c.post(
    `${base()}/client-accounts/${account.id}/invitations`,
    { email: "flatmate@example.com" },
    tino,
  );
  expect(invite.statusCode).toBe(201);
  // Someone who lives there is not a party to the lease.
  await c.accept("flatmate@example.com");
  const flatmate = await c.signIn("flatmate@example.com");
  expect((await c.get("/me/leases", flatmate)).json()).toEqual([]);
  expect((await c.get(`${base()}/leases/${leaseId}`, flatmate)).statusCode).toBe(404);
  // Once he administers the account, the landlord cannot name someone else.
  const again = { email: "other@example.com" };
  expect((await c.post(`${base()}/leases/${leaseId}/invitations`, again, admin)).statusCode).toBe(
    409,
  );
});

it("allows one lease per unit at a time, even when two are signed together", async () => {
  expect(
    (await lease(rented, { startsOn: day(10), lesseeAccountId: olgaAccount }, admin)).statusCode,
  ).toBe(409);
  const free = await unit("3C");
  const results = await Promise.all(
    [1, 2].map(() => lease(free, { startsOn: day(0), lesseeAccountId: olgaAccount }, admin)),
  );
  expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([201, 409]);
});

it("lets only the owner lease a sold unit, and shows the staff nothing of it", async () => {
  const lessee = { name: "Rita", email: "rita@example.com" };
  const input = { startsOn: day(-5), endsOn: day(-1), rentCents: 120_000, lessee };
  expect((await lease(sold, input, admin)).statusCode).toBe(403);
  expect((await lease(sold, input, tino)).statusCode).toBe(403);
  expect((await lease(rented, input, olga)).statusCode).toBe(403);
  // She cannot try account ids: only the ones that already leased from her.
  const { lessee: tinos } = ((await c.get("/me/leases", tino)).json() as Lease[])[0]!;
  expect(
    (await lease(sold, { startsOn: day(0), lesseeAccountId: tinos.id }, olga)).statusCode,
  ).toBe(404);

  const res = await lease(sold, input, olga);
  expect(res.statusCode).toBe(201);
  // Past the agreed end, but nobody ended it.
  expect(res.json()).toMatchObject({ state: "in_force", rentCents: 120_000 });

  const path = `${base()}/leases/${id(res)}`;
  expect((await c.get(path, admin)).statusCode).toBe(404);
  expect((await c.get(`${base()}/leases?unitId=${sold}`, concierge)).json()).toEqual([]);
  // Nor by the name of the account, or in the audit trail.
  const accounts = (await c.get(`${base()}/client-accounts`, admin)).json() as { name: string }[];
  expect(accounts.filter((a) => a.name.startsWith("Rita"))).toMatchObject([{ name: "Rita" }]);
  const audited = await handle.db.orm.public.AuditRecords.where({
    action: "lease.created",
    subjectId: id(res),
  }).first();
  expect(audited!.metadata).toEqual({});
  expect((await c.get(path, tino)).statusCode).toBe(404);
  expect((await c.put(path, terms, admin)).statusCode).toBe(403);
  expect((await c.put(path, { ...terms, rentCents: 125_000 }, olga)).json()).toMatchObject({
    rentCents: 125_000,
  });
});

it("reserves common areas for free, until the lease ends", async () => {
  const mine = ((await c.get("/me/leases", tino)).json() as Lease[])[0]!;
  const reserve = (hour: string) =>
    c.post(
      `${base()}/reservations`,
      {
        resourceId: poolId,
        clientAccountId: mine.lessee.id,
        startsAt: `${day(2)}T${hour}:00:00Z`,
        endsAt: `${day(2)}T${Number(hour) + 1}:00:00Z`,
      },
      tino,
    );
  const reserved = await reserve("10");
  expect(reserved.statusCode).toBe(201);
  expect(reserved.json()).toMatchObject({ costCents: 0 });

  const end = (endedOn: string, token = admin) =>
    c.post(`${base()}/leases/${mine.id}/end`, { endedOn }, token);
  expect((await end(day(1), tino)).statusCode).toBe(403);
  expect((await end(day(-60))).statusCode).toBe(400);
  // Until the last day has passed, the lessee is still in and the day can be corrected.
  expect((await end(day(1))).json()).toMatchObject({ state: "in_force", endedOn: day(1) });
  expect((await reserve("12")).statusCode).toBe(201);
  const leases = t.app.get(LeasesService);
  expect(await leases.closeEnded()).toBe(0);
  expect(await leases.closeEnded(new Date(Date.now() + 2 * 86_400_000))).toBe(1);
  expect(await leases.closeEnded(new Date(Date.now() + 2 * 86_400_000))).toBe(0);
  expect((await reserve("14")).statusCode).toBe(403);
  expect((await end(day(3))).statusCode).toBe(409);
});

it("moves a lease in force to the new owner and leaves the ended ones with the old", async () => {
  const flat = await unit("4D");
  const first = await lease(
    flat,
    { startsOn: day(-90), lessee: { name: "Uma", email: "uma@example.com" } },
    admin,
  );
  await c.post(`${base()}/leases/${id(first)}/end`, { endedOn: day(-40) }, admin);
  expect(await buildingsOf((first.json() as Lease).lessee.id)).toEqual([]);
  const second = await lease(
    flat,
    { startsOn: day(-39), lessee: { name: "Vera", email: "vera@example.com" } },
    admin,
  );

  const sell = (ownerAccountId: string | null) =>
    c.put(`${base()}/units/${flat}/owner`, { ownerAccountId }, admin);
  expect((await sell((second.json() as Lease).lessee.id)).statusCode).toBe(409);
  expect((await sell(olgaAccount)).statusCode).toBe(200);
  const hers = (await c.get("/me/leases", olga)).json() as Lease[];
  expect(hers.map((l) => l.id)).toContain(id(second));
  expect(hers.map((l) => l.id)).not.toContain(id(first));
  expect((await c.get(`${base()}/leases/${id(first)}`, admin)).json()).toMatchObject({
    landlord: null,
    organization: { name: expect.any(String) },
    state: "ended",
  });
});

it("gives a person the units and leases of the accounts they administer", async () => {
  const filed = await c.post(`${base()}/data-subject-requests`, { type: "export" }, olga);
  expect(filed.statusCode).toBe(201);
  const file = await c.get(`${base()}/data-subject-requests/${id(filed)}/export`, admin);
  expect(file.statusCode).toBe(200);
  const units = (file.json() as { units: { name: string }[] }).units;
  expect(units.map((u) => u.name).sort()).toEqual(["2B", "4D"]);
  const [own] = (
    (await c.get("/me/data", olga)).json() as { organizations: { leases: { as: string }[] }[] }
  ).organizations;
  expect(new Set(own!.leases.map((l) => l.as))).toEqual(new Set(["landlord", "lessee"]));
});

it("sells to someone new by email, and lists where a person works", async () => {
  const flat = await unit("5E");
  const path = `${base()}/units/${flat}/owner`;
  const sale = await c.put(path, { buyer: { name: "Olga", email: "nuria@example.com" } }, admin);
  // Another Olga has an account already, so this one is numbered.
  expect(sale.json()).toMatchObject({ ownerAccount: { name: "Olga 2", joined: false } });
  const again = { email: "nuria@example.com" };
  expect((await c.post(`${path}/invitations`, again, admin)).statusCode).toBe(201);
  await c.accept("nuria@example.com", "Nuria");
  const nuria = await c.signIn("nuria@example.com");
  expect((await c.get("/me/units", nuria)).json()).toMatchObject([{ id: flat }]);
  expect((await c.post(`${path}/invitations`, again, admin)).statusCode).toBe(409);
  expect((await c.put(path, { ownerAccountId: null }, admin)).json()).toMatchObject({
    ownerAccount: null,
  });
  expect((await c.get("/me/units", nuria)).json()).toEqual([]);

  expect((await c.get("/me/organizations", concierge)).json()).toEqual([
    { id: orgA.id, name: "alpha", permissions: ["units.view", "leases.view"] },
  ]);
  expect((await c.get("/me/organizations", nuria)).json()).toEqual([]);
});

import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { ROWS } from "./portfolio.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let org: TestOrganization;
let other: TestOrganization;
let admin: string;
let concierge: string;
let sol: string;
let luna: string;
let sold: string;

interface Table {
  total: number;
  rows: Record<string, unknown>[];
  totals: Record<string, number>;
}

const base = () => `/organizations/${org.id}`;
const id = (res: { json(): unknown }) => (res.json() as { id: string }).id;
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const table = async (path: string, token = admin) => {
  const res = await c.get(`${base()}/portfolio/${path}`, token);
  expect(res.statusCode).toBe(200);
  return res.json() as Table;
};
const names = (found: Table, key = "name") => found.rows.map((row) => row[key]);

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  org = await c.newOrganization("alpha");
  other = await c.newOrganization("beta");
  admin = (await c.onboard(org, "admin@example.com")).accessToken;
  const role = await handle.db.orm.public.Roles.create({
    organizationId: org.id,
    name: "Concierge",
    permissions: ["units.view"],
  });
  concierge = (await c.onboard(org, "concierge@example.com", role.id)).accessToken;

  const building = async (name: string) =>
    id(
      await c.post(
        `${base()}/buildings`,
        { name, type: "residential", timeZone: "Europe/Madrid" },
        admin,
      ),
    );
  sol = await building("Sol");
  luna = await building("Luna");
  const unit = async (buildingId: string, name: string, kind = "home") =>
    id(await c.post(`${base()}/units`, { buildingId, name, kind }, admin));
  const lease = async (unitId: string, name: string, terms: object, token = admin) =>
    id(
      await c.post(
        `${base()}/units/${unitId}/leases`,
        {
          kind: "primary_home",
          startsOn: day(-300),
          rentCents: 100_000,
          lessee: { name, email: `${name.toLowerCase()}@example.com` },
          ...terms,
        },
        token,
      ),
    );
  const a1 = await unit(sol, "1A");
  const a1Lease = await lease(a1, "Tino", { endsOn: day(30) });
  await c.accept("tino@example.com", "Tino");
  await lease(await unit(sol, "1B"), "Uma", { endsOn: day(400), rentCents: 80_000 });
  await lease(await unit(luna, "2A"), "Vera", { startsOn: day(20), rentCents: 70_000 });
  const past = await lease(await unit(luna, "2B"), "Wanda", {});
  await c.post(`${base()}/leases/${past}/end`, { endedOn: day(-10) }, admin);
  await unit(luna, "P-1", "parking");

  sold = await unit(sol, "3C");
  await c.put(
    `${base()}/units/${sold}/owner`,
    { buyer: { name: "Olga", email: "olga@example.com" } },
    admin,
  );
  await c.accept("olga@example.com", "Olga");
  const olga = await c.signIn("olga@example.com");
  await lease(sold, "Xenia", { rentCents: 999_900 }, olga);

  const expense = (body: object, token = admin) =>
    c.post(
      `${base()}/expenses`,
      { kind: "repair", buildingId: sol, amountCents: 10_000, issuedOn: day(0), ...body },
      token,
    );
  await expense({ supplier: "Fontanería 100%", paidOn: day(0) });
  await expense({ kind: "water", unitId: a1, leaseId: a1Lease, amountCents: 5_000 });
  await expense({
    kind: "insurance",
    buildingId: luna,
    amountCents: 70_000,
    issuedOn: "2020-01-15",
  });
  await expense({ unitId: sold, amountCents: 999_900, supplier: "Secret" }, olga);
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("finds, filters and sorts units", async () => {
  const all = await table("units");
  expect(all.total).toBe(6);
  // By building and then name, unless asked otherwise.
  expect(names(all)).toEqual(["2A", "2B", "P-1", "1A", "1B", "3C"]);
  expect(all.rows[0]).toMatchObject({
    state: "vacant",
    person: "Vera (Luna, 2A)",
    leasedFrom: day(20),
  });
  expect(all.rows[3]).toMatchObject({ state: "leased", rentCents: 100_000, leasedFrom: null });

  expect(names(await table("units?state=vacant"))).toEqual(["2A", "2B", "P-1"]);
  expect(names(await table(`units?state=leased&buildingId=${sol}`))).toEqual(["1A", "1B"]);
  expect(names(await table("units?kind=parking"))).toEqual(["P-1"]);
  expect(names(await table("units?q=UMA"))).toEqual(["1B"]);
  expect(names(await table("units?sort=-name"))).toEqual(["P-1", "3C", "2B", "2A", "1B", "1A"]);
  // What has no value goes last in both directions.
  expect(names(await table("units?sort=rent")).slice(0, 3)).toEqual(["2A", "1B", "1A"]);
  expect(names(await table("units?sort=-rent")).slice(0, 3)).toEqual(["1A", "1B", "2A"]);
});

it("shows a sold unit as sold and nothing else", async () => {
  const [row] = (await table("units?state=sold")).rows;
  expect(row).toMatchObject({ name: "3C", person: "Olga", rentCents: null });
  expect((await table("units?q=xenia")).total).toBe(0);
  expect((await table("leases?q=xenia")).total).toBe(0);
  expect((await table("expenses?q=secret")).total).toBe(0);
  expect((await table(`expenses?unitId=${sold}`)).total).toBe(0);
});

it("finds leases by state, end and invitation, with what they add up to", async () => {
  const inForce = await table("leases?state=in_force&sort=lessee");
  expect(names(inForce, "unit")).toEqual(["1A", "1B"]);
  expect(inForce.totals).toEqual({ rentCents: 180_000 });
  expect(names(await table("leases?state=ended"), "unit")).toEqual(["2B"]);
  expect(names(await table("leases?state=upcoming"), "unit")).toEqual(["2A"]);
  expect(names(await table("leases?endsWithinDays=90"), "unit")).toEqual(["1A"]);
  expect(names(await table("leases?joined=true"), "unit")).toEqual(["1A"]);
  expect((await table("leases")).totals.rentCents).toBe(180_000);
});

it("finds expenses, with what they add up to", async () => {
  const all = await table("expenses");
  expect(all.total).toBe(3);
  expect(all.totals).toEqual({ amountCents: 85_000, pendingCents: 75_000, lesseeCents: 5_000 });
  const pending = await table("expenses?paid=false&sort=-amount");
  expect(names(pending, "kind")).toEqual(["insurance", "water"]);
  expect(names(await table("expenses?borneBy=lessee"), "unit")).toEqual(["1A"]);
  expect(names(await table("expenses?to=2020-12-31"), "building")).toEqual(["Luna"]);
  // Looked for as it is, not as a pattern.
  expect((await table("expenses?q=100%25")).total).toBe(1);
  expect((await table("expenses?q=1%250")).total).toBe(0);
});

it("counts the buildings and what needs attention", async () => {
  const res = await c.get(`${base()}/portfolio/buildings`, admin);
  expect(res.json()).toMatchObject([
    { name: "Luna", units: 3, leased: 0, vacant: 3, sold: 0, rentCents: 0 },
    { name: "Sol", units: 3, leased: 2, vacant: 0, sold: 1, rentCents: 180_000 },
  ]);
  const summary = (await c.get(`${base()}/portfolio/summary`, admin)).json() as {
    expenses: { byMonth: { month: string; amountCents: number }[] };
  };
  expect(summary).toMatchObject({
    units: { leased: 2, vacant: 3, sold: 1 },
    leases: { endingSoon: 1, notJoined: 2, rentCents: 180_000 },
    expenses: { unpaid: 2, unpaidCents: 75_000 },
  });
  expect(summary.expenses.byMonth).toHaveLength(12);
  expect(summary.expenses.byMonth.at(-1)).toEqual({
    month: day(0).slice(0, 7),
    amountCents: 15_000,
  });
});

it("shows each person only what their role lets them", async () => {
  const units = await table("units", concierge);
  expect(units.total).toBe(6);
  expect(units.rows.every((r) => r.rentCents === null && r.state !== "leased")).toBe(true);
  expect(units.rows.filter((r) => r.person).map((r) => r.person)).toEqual(["Olga"]);
  expect((await c.get(`${base()}/portfolio/summary`, concierge)).json()).toMatchObject({
    units: null,
    leases: null,
    expenses: null,
  });
  for (const path of ["leases", "expenses"])
    expect((await c.get(`${base()}/portfolio/${path}`, concierge)).statusCode).toBe(403);
  const elsewhere = `/organizations/${other.id}/portfolio/units`;
  expect((await c.get(elsewhere, admin)).statusCode).toBe(403);
});

it("brings the rows in stretches, with the total in each", async () => {
  const house = id(
    await c.post(
      `${base()}/buildings`,
      { name: "Big", type: "residential", timeZone: "UTC" },
      admin,
    ),
  );
  await handle.db.orm.public.Units.createAndCount(
    Array.from({ length: ROWS + 3 }, (_, i) => ({
      organizationId: org.id,
      buildingId: house,
      name: `U${String(i).padStart(3, "0")}`,
      kind: "home" as const,
    })),
  );
  const path = `units?buildingId=${house}`;
  const [first, second, beyond] = await Promise.all([
    table(path),
    table(`${path}&offset=${ROWS}&limit=2`),
    table(`${path}&offset=5000`),
  ]);
  expect(first.rows).toHaveLength(ROWS);
  expect(names(second)).toEqual([`U${ROWS}`, `U${ROWS + 1}`]);
  expect(beyond.rows).toEqual([]);
  for (const found of [first, second, beyond]) expect(found.total).toBe(ROWS + 3);
});

it("rejects a filter it does not know", async () => {
  for (const query of ["sort=owner", "state=lost", "offset=-1", "limit=1001", "color=red"])
    expect((await c.get(`${base()}/portfolio/units?${query}`, admin)).statusCode).toBe(400);
});

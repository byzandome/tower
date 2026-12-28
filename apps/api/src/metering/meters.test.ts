import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { addDays } from "./calendar.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let org: TestOrganization;
let admin: string;
let adminId: string;
let olga: string;
let tino: string;
let flat: string;
let sold: string;
let lease: string;
let light: string;

interface Meter {
  id: string;
  kind: string;
  unit: { id: string };
  readings: { day: string; amount: number }[];
  hoursUntil: string | null;
  estimate: { cost: { totalCents: number } | null } | null;
}

const base = () => `/organizations/${org.id}`;
const id = (res: { json(): unknown }) => (res.json() as { id: string }).id;
const mine = async (token: string) => (await c.get("/me/meters", token)).json() as Meter[];
const today = new Date().toISOString().slice(0, 10);
const day = (offset: number) => addDays(today, offset);
/** Complete days up to `until`, with 0.5 kWh in each hour. */
const hourly = (until: string, days: number) =>
  [
    "cups;date;time;consumptionKWh",
    ...Array.from({ length: days * 24 }, (_, i) => {
      const date = addDays(until, -Math.floor(i / 24)).replaceAll("-", "/");
      return `ES1;${date};${String((i % 24) + 1).padStart(2, "0")}:00;0,5`;
    }),
  ].join("\n");
const upload = async (meterId: string, text: string, token: string) => {
  const response = await t.app.fetch(
    new Request(`http://localhost/me/meters/${meterId}/hours`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}`, "content-type": "text/csv" },
      body: text,
    }),
  );
  return { statusCode: response.status, body: (await response.json()) as object };
};

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  org = await c.newOrganization("alpha");
  ({ accessToken: admin, personId: adminId } = await c.onboard(org, "admin@example.com"));
  const building = { name: "Residencial Sol", type: "residential", timeZone: "UTC" };
  const buildingId = id(await c.post(`${base()}/buildings`, building, admin));
  const unit = async (name: string) =>
    id(await c.post(`${base()}/units`, { buildingId, name, kind: "home" }, admin));
  flat = await unit("1A");
  sold = await unit("2B");
  lease = id(
    await c.post(
      `${base()}/units/${flat}/leases`,
      {
        kind: "primary_home",
        rentCents: 95_000,
        startsOn: day(-300),
        lessee: { name: "Tino", email: "tino@example.com" },
      },
      admin,
    ),
  );
  await c.accept("tino@example.com", "Tino");
  tino = await c.signIn("tino@example.com");
  await c.put(
    `${base()}/units/${sold}/owner`,
    { buyer: { name: "Olga", email: "olga@example.com" } },
    admin,
  );
  await c.accept("olga@example.com", "Olga");
  olga = await c.signIn("olga@example.com");
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("lets only whoever holds the unit add its meters, once", async () => {
  const add = (unitId: string, kind: string, token: string) =>
    c.post("/me/meters", { unitId, kind }, token);
  const created = await add(flat, "electricity", tino);
  expect(created.statusCode).toBe(201);
  light = id(created);
  expect((await add(flat, "electricity", tino)).statusCode).toBe(409);
  expect((await add(flat, "gas", tino)).statusCode).toBe(400);
  expect((await add(sold, "water", olga)).statusCode).toBe(201);
  // The Organization of the unit, an owner of another one, and a unit that does not exist.
  expect((await add(flat, "water", admin)).statusCode).toBe(403);
  expect((await add(flat, "water", olga)).statusCode).toBe(403);
  expect((await add(sold, "water", tino)).statusCode).toBe(403);
  expect((await add(crypto.randomUUID(), "water", tino)).statusCode).toBe(403);
});

it("estimates next month from readings and a tariff", async () => {
  const read = (offset: number, amount: number) =>
    c.post(`/me/meters/${light}/readings`, { day: day(offset), amount }, tino);
  expect((await read(-20, 100_000)).statusCode).toBe(204);
  expect((await read(0, 300_000)).statusCode).toBe(204);
  expect((await read(-10, 301_000)).statusCode).toBe(409);
  expect((await read(-30, 100_001)).statusCode).toBe(409);
  expect((await read(2, 400_000)).statusCode).toBe(400);
  expect((await read(-10, 150_000)).statusCode).toBe(204);
  // The same day again corrects it.
  expect((await read(-10, 160_000)).statusCode).toBe(204);
  expect((await mine(tino))[0]).toMatchObject({
    readings: [
      { day: day(0), amount: 300_000 },
      { day: day(-10), amount: 160_000 },
      { day: day(-20), amount: 100_000 },
    ],
    estimate: { basis: "recent", sampleDays: 20, cost: null },
  });

  const tariff = { unitPrice: 0.15, vatPercent: 21, powerKw: 4, powerPrice: 0.1 };
  const set = (body: object) => c.put(`/me/meters/${light}/tariff`, body, tino);
  expect((await set({ ...tariff, flatPrice: 0.1 })).statusCode).toBe(400);
  expect((await set({ ...tariff, unitPrice: -1 })).statusCode).toBe(400);
  expect((await set(tariff)).statusCode).toBe(204);
  const [meter] = await mine(tino);
  expect(meter).toMatchObject({ tariff });
  expect(meter!.estimate!.cost!.totalCents).toBeGreaterThan(0);

  expect((await c.del(`/me/meters/${light}/readings/${day(-10)}`, tino)).statusCode).toBe(204);
  expect((await c.del(`/me/meters/${light}/readings/${day(-10)}`, tino)).statusCode).toBe(404);
});

it("reads the hours of a file, and replaces the days it had", async () => {
  expect(await upload(light, hourly(day(-1), 30), tino)).toMatchObject({
    statusCode: 200,
    body: { days: 30, incomplete: 0, from: day(-30), to: day(-1) },
  });
  expect((await upload(light, hourly(day(-1), 10), tino)).statusCode).toBe(200);
  const [meter] = await mine(tino);
  expect(meter).toMatchObject({ hoursUntil: day(-1), estimate: { sampleDays: 30 } });
  const csv = await c.get(`/me/meters/${light}/data.csv`, tino);
  expect(csv.body).toContain(`${day(-1)},24,0.5,\r\n`);
  expect(csv.body).toContain(`${day(0)},,,300\r\n`);

  expect((await upload(light, "hello", tino)).statusCode).toBe(400);
  expect((await upload(light, hourly(day(3), 2), tino)).statusCode).toBe(400);
  const [water] = await mine(olga);
  expect((await upload(water!.id, hourly(day(-1), 2), olga)).statusCode).toBe(400);
});

it("shows a meter to nobody else, whoever they are", async () => {
  expect(await mine(admin)).toEqual([]);
  expect((await mine(olga)).map((meter) => meter.kind)).toEqual(["water"]);
  for (const token of [admin, olga]) {
    const reading = { day: day(0), amount: 1 };
    const answers = await Promise.all([
      c.get(`/me/meters/${light}/data.csv`, token),
      c.post(`/me/meters/${light}/readings`, reading, token),
      c.put(`/me/meters/${light}/tariff`, { unitPrice: 1, vatPercent: 21 }, token),
      c.del(`/me/meters/${light}/readings/${day(0)}`, token),
      c.del(`/me/meters/${light}`, token),
      upload(light, hourly(day(-1), 1), token),
    ]);
    expect(answers.map((answer) => answer.statusCode)).toEqual([404, 404, 404, 404, 404, 404]);
  }
  const audit = await handle.db.orm.public.AuditRecords.select("action").all();
  expect(audit.filter(({ action }) => action.includes("meter"))).toEqual([]);
});

it("stays closed to whoever gets the account", async () => {
  const { lesseeAccountId, organizationId } = await handle.db.orm.public.Leases.whereUnique({
    id: lease,
  }).firstOrThrow();
  await handle.db.orm.public.ClientAccountMembers.create({
    organizationId,
    clientAccountId: lesseeAccountId,
    personId: adminId,
    role: "member",
  });
  const handOver = async (token: string) =>
    (
      await c.put(
        `${base()}/client-accounts/${lesseeAccountId}/owner`,
        { personId: adminId },
        token,
      )
    ).statusCode;
  expect(await handOver(admin)).toBe(403);
  expect(await handOver(tino)).toBe(200);
  expect(await mine(admin)).toEqual([]);
  expect((await mine(tino)).map((meter) => meter.id)).toEqual([light]);
});

it("gives the consumption to the person alone, and erases it", async () => {
  const request = async (type: string) =>
    id(await c.post(`${base()}/data-subject-requests`, { type }, tino));
  const url = (requestId: string, action: string) =>
    `${base()}/data-subject-requests/${requestId}/${action}`;
  const file = await c.get(url(await request("export"), "export"), admin);
  expect(file.json()).not.toHaveProperty("meters");
  const own = (await c.get("/me/data", tino)).json() as {
    organizations: { meters: { hours: object[] }[] }[];
  };
  expect(own.organizations).toMatchObject([
    { meters: [{ unit: "1A", readings: [{ amount: 100_000 }, { amount: 300_000 }] }] },
  ]);
  expect(own.organizations[0]!.meters[0]!.hours).toHaveLength(30);
  const erased = await c.post(url(await request("deletion"), "complete"), {}, admin);
  expect(erased.statusCode).toBeLessThan(300);
  const left = await handle.db.orm.public.Meters.select("kind").all();
  expect(left.map((meter) => meter.kind)).toEqual(["water"]);
  expect(await handle.db.orm.public.MeterHours.select("day").all()).toEqual([]);
});

it("deletes a meter with all it recorded", async () => {
  const [water] = await mine(olga);
  await c.post(`/me/meters/${water!.id}/readings`, { day: day(0), amount: 5_000 }, olga);
  expect((await c.del(`/me/meters/${water!.id}`, olga)).statusCode).toBe(204);
  expect(await mine(olga)).toEqual([]);
  expect(await handle.db.orm.public.MeterReadings.select("day").all()).toEqual([]);
});

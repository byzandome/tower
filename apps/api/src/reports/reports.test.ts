import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { toCsv } from "./csv.ts";

let t: TestApp;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let roomId: string;
let cafeId: string;
let coffeeId: string;
let acme: string;
let ana: { personId: string; cookie: string };

const base = () => `/organizations/${orgA.id}`;
const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const window = (days = 7) => `from=${day(0)}T00:00:00Z&to=${day(days)}T00:00:00Z`;
const reserve = (offset: number, from: string, to: string) =>
  c.post(
    `${base()}/reservations`,
    {
      resourceId: roomId,
      clientAccountId: acme,
      startsAt: `${day(offset)}T${from}:00Z`,
      endsAt: `${day(offset)}T${to}:00Z`,
    },
    ana.cookie,
  );

beforeAll(async () => {
  t = await startTestApp();
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).cookie;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).cookie;
  const post = async (url: string, body: unknown) =>
    ((await c.post(url, body, admin)).json() as { id: string }).id;
  const buildingId = await post(`${base()}/buildings`, {
    name: "Torre",
    type: "office",
    timeZone: "UTC",
  });
  await c.put(
    `${base()}/buildings/${buildingId}/opening-hours`,
    {
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opensAt: "08:00",
        closesAt: "20:00",
      })),
    },
    admin,
  );
  const rooms = await post(`${base()}/services`, {
    buildingId,
    name: "Meeting rooms",
    reservable: true,
    requestable: false,
    booking: {
      slotMinutes: 30,
      creditsPerSlot: 2,
      minSlots: 1,
      maxSlots: 8,
      advanceDays: 14,
      leadMinutes: 0,
      bufferMinutes: 0,
    },
  });
  await c.put(
    `${base()}/services/${rooms}/cancellation-policy`,
    { tiers: [{ hoursBefore: 24, refundPercent: 100 }] },
    admin,
  );
  roomId = await post(`${base()}/services/${rooms}/resources`, { name: "Room A", capacity: 1 });
  cafeId = await post(`${base()}/services`, {
    buildingId,
    name: "Cafeteria",
    reservable: false,
    requestable: true,
  });
  coffeeId = await post(`${base()}/services/${cafeId}/items`, {
    name: "Coffee, large",
    priceCredits: 3,
  });
  acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [buildingId] }, admin);
  await c.post(
    `${base()}/client-accounts/${acme}/invitations`,
    { email: "ana@example.com" },
    admin,
  );
  const accepted = await c.post("/invitations/accept", {
    token: c.tokenFor("ana@example.com"),
    name: "=SUM(1)",
    password: PASSWORD,
  });
  ana = {
    personId: (accepted.json() as { personId: string }).personId,
    cookie: await c.signIn("ana@example.com"),
  };
  await c.post(
    `${base()}/client-accounts/${acme}/wallet/adjustments`,
    { amount: 100, note: "Seed" },
    admin,
  );
  expect((await reserve(2, "10:00", "12:00")).statusCode).toBe(201); // 4 slots x 2 = 8 credits, 2 h
  const second = await reserve(3, "10:00", "11:00"); // 4 credits
  await c.post(
    `${base()}/reservations/${(second.json() as { id: string }).id}/cancel`,
    {},
    ana.cookie,
  );
  const request = await c.post(
    `${base()}/requests`,
    {
      serviceId: cafeId,
      clientAccountId: acme,
      items: [{ catalogItemId: coffeeId, quantity: 2 }],
    },
    ana.cookie,
  );
  expect(request.statusCode).toBe(201);
}, 180_000);

afterAll(async () => {
  await t?.stop();
});

it("summarises reservations, occupancy, credits and requests for a period", async () => {
  const res = await c.get(`${base()}/reports/dashboard?${window()}`, admin);
  expect(res.statusCode).toBe(200);
  const body = res.json() as {
    reservations: {
      confirmed: number;
      cancelled: number;
      bookedHours: number;
      byService: { occupancyPercent: number }[];
    };
    credits: { spent: number; refunded: number; recharged: number; adjusted: number };
    requests: { open: number; delivered: number; byService: { name: string }[] };
  };
  expect(body.reservations).toMatchObject({ confirmed: 1, cancelled: 1, bookedHours: 2 });
  // 2 booked hours over 7 days x 12 open hours x 1 room.
  expect(body.reservations.byService[0]!.occupancyPercent).toBeCloseTo(2.4, 1);
  expect(body.credits).toEqual({ spent: 18, refunded: 4, recharged: 0, adjusted: 100 });
  expect(body.requests).toMatchObject({ open: 1, delivered: 0 });
  expect(body.requests.byService[0]!.name).toBe("Cafeteria");
});

it("rejects empty, reversed and oversized periods", async () => {
  expect((await c.get(`${base()}/reports/dashboard`, admin)).statusCode).toBe(400);
  expect(
    (
      await c.get(
        `${base()}/reports/dashboard?from=${day(5)}T00:00:00Z&to=${day(1)}T00:00:00Z`,
        admin,
      )
    ).statusCode,
  ).toBe(400);
  expect((await c.get(`${base()}/reports/dashboard?${window(120)}`, admin)).statusCode).toBe(400);
  expect((await c.get(`${base()}/reports/credits.csv?${window(400)}`, admin)).statusCode).toBe(400);
});

it("exports the reservations as CSV, with formulas defused", async () => {
  const res = await c.get(`${base()}/reports/reservations.csv?${window()}`, admin);
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
  expect(res.headers["content-disposition"]).toContain("reservations.csv");
  const lines = res.body.trim().split("\r\n");
  expect(lines[0]).toBe(
    "id,service,resource,client_account,person,starts_at,ends_at,seats,status,credits_cost,credits_refunded,checked_in_at",
  );
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain("Meeting rooms,Room A,Acme,'=SUM(1)");
  expect(lines[1]).toContain(",confirmed,8,");
  expect(lines[2]).toContain(",cancelled,4,4,");
});

it("exports credit movements, requests and the audit trail", async () => {
  const credits = (await c.get(`${base()}/reports/credits.csv?${window()}`, admin)).body
    .trim()
    .split("\r\n");
  expect(credits[0]).toContain("kind,amount");
  expect(credits.filter((l) => l.includes(",adjustment,100,"))).toHaveLength(1);
  expect(credits.filter((l) => l.includes(",reservation,-"))).toHaveLength(2);
  expect(credits.filter((l) => l.includes(",refund,4,"))).toHaveLength(1);

  const requests = (
    await c.get(`${base()}/reports/requests.csv?${window()}&serviceId=${cafeId}`, admin)
  ).body
    .trim()
    .split("\r\n");
  expect(requests).toHaveLength(2);
  expect(requests[1]).toContain(',open,6,"Coffee, large",2,3');

  const audit = await c.get(`${base()}/reports/audit.csv?${window()}`, admin);
  expect(audit.body).toContain("reservation.created");
  expect(audit.body).toContain("request.created");
  expect(audit.body).not.toContain("beta");
});

it("shows reports only to the right people and organization", async () => {
  expect((await c.get(`${base()}/reports/dashboard?${window()}`, ana.cookie)).statusCode).toBe(403);
  expect((await c.get(`${base()}/reports/audit.csv?${window()}`, ana.cookie)).statusCode).toBe(403);
  expect((await c.get(`${base()}/reports/dashboard?${window()}`, adminB)).statusCode).toBe(403);
  const own = await c.get(`/organizations/${orgB.id}/reports/reservations.csv?${window()}`, adminB);
  expect(own.body.trim().split("\r\n")).toHaveLength(1); // header only: nothing leaks across organizations
});

it("quotes CSV cells that need it", () => {
  expect(
    toCsv(
      ["a", "b"],
      [
        ["x,y", 'say "hi"'],
        ["line\nbreak", null],
        ["+1", 5],
        ["ok", new Date(0)],
      ],
    ),
  ).toBe(
    'a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",\r\n\'+1,5\r\nok,1970-01-01T00:00:00.000Z\r\n',
  );
});

import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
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
let ana: { personId: string; accessToken: string };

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
    ana.accessToken,
  );

beforeAll(async () => {
  t = await startTestApp();
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).accessToken;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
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
      pricePerSlotCents: 2,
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
    priceCents: 3,
  });
  acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [buildingId] }, admin);
  await c.post(
    `${base()}/client-accounts/${acme}/invitations`,
    { email: "ana@example.com" },
    admin,
  );
  const accepted = await c.accept("ana@example.com", "=SUM(1)");
  ana = {
    personId: (accepted.json() as { personId: string }).personId,
    accessToken: await c.signIn("ana@example.com"),
  };
  expect((await reserve(2, "10:00", "12:00")).statusCode).toBe(201); // 4 slots x 2 = 8 cents, 2 h
  const second = await reserve(3, "10:00", "11:00"); // 4 cents
  await c.post(
    `${base()}/reservations/${(second.json() as { id: string }).id}/cancel`,
    {},
    ana.accessToken,
  );
  const request = await c.post(
    `${base()}/requests`,
    {
      serviceId: cafeId,
      clientAccountId: acme,
      items: [{ catalogItemId: coffeeId, quantity: 2 }],
    },
    ana.accessToken,
  );
  expect(request.statusCode).toBe(201);
}, 180_000);

afterAll(async () => {
  await t?.stop();
});

it("summarises reservations, occupancy, charges and requests for a period", async () => {
  const res = await c.get(`${base()}/reports/dashboard?${window()}`, admin);
  expect(res.statusCode).toBe(200);
  const body = res.json() as {
    reservations: {
      confirmed: number;
      cancelled: number;
      bookedHours: number;
      byService: { occupancyPercent: number }[];
    };
    charges: { chargedCents: number; refundedCents: number };
    requests: { open: number; delivered: number; byService: { name: string }[] };
  };
  expect(body.reservations).toMatchObject({ confirmed: 1, cancelled: 1, bookedHours: 2 });
  // 2 booked hours over 7 days x 12 open hours x 1 room.
  expect(body.reservations.byService[0]!.occupancyPercent).toBeCloseTo(2.4, 1);
  expect(body.charges).toEqual({ chargedCents: 18, refundedCents: 4 });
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
  expect((await c.get(`${base()}/reports/charges.csv?${window(400)}`, admin)).statusCode).toBe(400);
});

it("exports the reservations as CSV, with formulas defused", async () => {
  const res = await c.get(`${base()}/reports/reservations.csv?${window()}`, admin);
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
  expect(res.headers["content-disposition"]).toContain("reservations.csv");
  const lines = res.body.trim().split("\r\n");
  expect(lines[0]).toBe(
    "id,service,resource,client_account,person,starts_at,ends_at,seats,status,cost_eur,refunded_eur,checked_in_at",
  );
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain("Meeting rooms,Room A,Acme,'=SUM(1)");
  expect(lines[1]).toContain(",confirmed,0.08,");
  expect(lines[2]).toContain(",cancelled,0.04,0.04,");
});

it("exports what each account owes, requests and the audit trail", async () => {
  const charges = (await c.get(`${base()}/reports/charges.csv?${window()}`, admin)).body
    .trim()
    .split("\r\n");
  expect(charges).toHaveLength(4);
  expect(charges[0]).toBe(
    "kind,id,at,client_account,person,service,status,cost_eur,refunded_eur,due_eur",
  );
  expect(charges.filter((l) => l.endsWith(",confirmed,0.08,0.00,0.08"))).toHaveLength(1);
  expect(charges.filter((l) => l.endsWith(",cancelled,0.04,0.04,0.00"))).toHaveLength(1);
  expect(charges.filter((l) => l.endsWith(",open,0.06,0.00,0.06"))).toHaveLength(1);

  const requests = (
    await c.get(`${base()}/reports/requests.csv?${window()}&serviceId=${cafeId}`, admin)
  ).body
    .trim()
    .split("\r\n");
  expect(requests).toHaveLength(2);
  expect(requests[1]).toContain(',open,0.06,"Coffee, large",2,0.03');

  const audit = await c.get(`${base()}/reports/audit.csv?${window()}`, admin);
  expect(audit.body).toContain("reservation.created");
  expect(audit.body).toContain("request.created");
  expect(audit.body).not.toContain("beta");
});

it("gives a person their reservations and requests, as staff export them too", async () => {
  const filed = await c.post(
    `${base()}/data-subject-requests`,
    { type: "access" },
    ana.accessToken,
  );
  const { id: requestId } = filed.json() as { id: string };
  const file = (
    await c.get(`${base()}/data-subject-requests/${requestId}/export`, admin)
  ).json() as { reservations: { costCents: number }[]; requests: object[] };
  expect(file.reservations.length).toBeGreaterThan(0);
  expect(file.requests).toMatchObject([
    { items: [{ name: "Coffee, large", quantity: 2, unitPriceCents: 3 }], costCents: 6 },
  ]);
  const own = (await c.get("/me/data", ana.accessToken)).json() as { organizations: object[] };
  expect(own.organizations).toMatchObject([
    { reservations: file.reservations, requests: file.requests },
  ]);
});

it("shows reports only to the right people and organization", async () => {
  expect((await c.get(`${base()}/reports/dashboard?${window()}`, ana.accessToken)).statusCode).toBe(
    403,
  );
  expect((await c.get(`${base()}/reports/audit.csv?${window()}`, ana.accessToken)).statusCode).toBe(
    403,
  );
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

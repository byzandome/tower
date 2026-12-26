import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { CreditsService } from "./credits.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let credits: CreditsService;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminPersonId: string;
let adminB: string;
let serviceId: string;
const rooms: string[] = [];
let acme: string;
let globex: string;
let ana: { personId: string; accessToken: string };
let ben: { personId: string; accessToken: string };
let dee: { personId: string; accessToken: string };
let cy: { personId: string; accessToken: string };

const base = () => `/organizations/${orgA.id}`;
const wallet = (account = acme) => `${base()}/client-accounts/${account}/wallet`;
const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const at = (offset: number, hhmm: string) => new Date(`${day(offset)}T${hhmm}:00Z`);
const reserve = (accessToken: string, room: number, offset: number, from: string, to: string) =>
  c.post(
    `${base()}/reservations`,
    {
      resourceId: rooms[room],
      clientAccountId: acme,
      startsAt: at(offset, from).toISOString(),
      endsAt: at(offset, to).toISOString(),
    },
    accessToken,
  );
const balance = async (accessToken = admin, account = acme) =>
  ((await c.get(wallet(account), accessToken)).json() as { balance: number }).balance;
const grant = (amount: number, account = acme) =>
  c.post(`${wallet(account)}/adjustments`, { amount, note: "test" }, admin);

async function newMember(email: string, account: string) {
  await c.post(`${base()}/client-accounts/${account}/invitations`, { email }, admin);
  const res = await c.accept(email);
  return {
    personId: (res.json() as { personId: string }).personId,
    accessToken: await c.signIn(email),
  };
}

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  credits = t.app.get(CreditsService);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  const a = await c.onboard(orgA, "admin-a@example.com");
  admin = a.accessToken;
  adminPersonId = a.personId;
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
  serviceId = await post(`${base()}/services`, {
    buildingId,
    name: "Meeting rooms",
    reservable: true,
    requestable: false,
    booking: {
      slotMinutes: 30,
      creditsPerSlot: 2,
      minSlots: 1,
      maxSlots: 4,
      advanceDays: 14,
      leadMinutes: 60,
      bufferMinutes: 0,
    },
  });
  await c.put(
    `${base()}/services/${serviceId}/cancellation-policy`,
    { tiers: [{ hoursBefore: 24, refundPercent: 100 }] },
    admin,
  );
  for (const name of ["A", "B", "C", "D", "E", "F"])
    rooms.push(await post(`${base()}/services/${serviceId}/resources`, { name, capacity: 1 }));

  acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  globex = await post(`${base()}/client-accounts`, { name: "Globex", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [buildingId] }, admin);
  ana = await newMember("ana@example.com", acme);
  ben = await newMember("ben@example.com", acme);
  dee = await newMember("dee@example.com", acme);
  cy = await newMember("cy@example.com", globex);
  await c.put(`${base()}/client-accounts/${acme}/owner`, { personId: ben.personId }, admin);
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("starts empty and only staff can add credits", async () => {
  expect(await balance()).toBe(0);
  expect((await grant(20)).statusCode).toBe(201);
  expect(
    (await c.post(`${wallet()}/adjustments`, { amount: 5, note: "x" }, ana.accessToken)).statusCode,
  ).toBe(403);
  expect(
    (await c.post(`${wallet()}/adjustments`, { amount: 0, note: "x" }, admin)).statusCode,
  ).toBe(400);
  expect(await balance()).toBe(20);
});

it("never lets an adjustment leave the wallet below zero", async () => {
  const res = await c.post(`${wallet()}/adjustments`, { amount: -21, note: "too much" }, admin);
  expect(res.statusCode).toBe(409);
  expect(await balance()).toBe(20);
});

it("charges a reservation and refunds it by the cancellation policy, once", async () => {
  const res = await reserve(ana.accessToken, 0, 5, "10:00", "11:00"); // 2 slots x 2 = 4
  expect(res.statusCode).toBe(201);
  expect(await balance()).toBe(16);
  const id = (res.json() as { id: string }).id;
  const cancelled = await c.post(`${base()}/reservations/${id}/cancel`, {}, ana.accessToken);
  expect(cancelled.statusCode).toBe(200);
  expect(await balance()).toBe(20);
  expect(
    (await c.post(`${base()}/reservations/${id}/cancel`, {}, ana.accessToken)).statusCode,
  ).toBe(409);
  expect(await balance()).toBe(20);
});

it("refuses a booking the wallet cannot pay, and leaves nothing behind", async () => {
  const res = await reserve(ana.accessToken, 1, 6, "10:00", "12:00"); // 8 credits
  expect(res.statusCode).toBe(201);
  expect((await reserve(ana.accessToken, 2, 6, "10:00", "12:00")).statusCode).toBe(201);
  expect(await balance()).toBe(4);
  const refused = await reserve(ana.accessToken, 3, 6, "10:00", "12:00");
  expect(refused.statusCode).toBe(402);
  const mine = (await c.get("/me/reservations", ana.accessToken)).json() as {
    resourceId: string;
  }[];
  expect(mine.some((r) => r.resourceId === rooms[3])).toBe(false);
  // The slot is still free for somebody who can pay.
  await grant(10);
  expect((await reserve(ana.accessToken, 3, 6, "10:00", "12:00")).statusCode).toBe(201);
});

it("lets only one of many simultaneous bookings spend the last credits", async () => {
  // The balance is 14 - 8 = 6; each booking costs 4.
  expect(await balance()).toBe(6);
  const results = await Promise.all(
    [4, 5, 4, 5].map((room, i) => reserve(ana.accessToken, room, 7 + (i % 2), "09:00", "10:00")),
  );
  const created = results.filter((r) => r.statusCode === 201).length;
  expect(created).toBe(1);
  expect(results.filter((r) => r.statusCode === 402 || r.statusCode === 409)).toHaveLength(3);
  expect(await balance()).toBe(2);
});

it("keeps the ledger append-only", async () => {
  await expect(
    handle.db.$executeRawUnsafe("update ledger_entries set amount = 1000"),
  ).rejects.toThrow(/append-only/);
  await expect(handle.db.$executeRawUnsafe("delete from ledger_entries")).rejects.toThrow(
    /append-only/,
  );
  await expect(handle.db.$executeRawUnsafe("truncate ledger_entries")).rejects.toThrow(
    /append-only/,
  );
});

it("records at most one charge and one refund per reservation", async () => {
  const charge = await handle.db.ledgerEntries.findFirst({
    where: { kind: "reservation" },
    take: 1,
  });
  await expect(
    handle.db.ledgerEntries.create({
      data: {
        organizationId: charge!.organizationId,
        walletId: charge!.walletId,
        amount: -1,
        kind: "reservation",
        reservationId: charge!.reservationId,
      },
    }),
  ).rejects.toThrow();
});

it("recharges once per month, at the first use of that month", async () => {
  await c.put(`${wallet()}/recharge`, { monthlyCredits: 50 }, admin);
  expect(
    (await c.put(`${wallet()}/recharge`, { monthlyCredits: 5 }, ana.accessToken)).statusCode,
  ).toBe(403);
  const before = await balance();
  expect(before).toBe(52); // this month's recharge landed on that first read
  expect(await balance()).toBe(52); // reading again adds nothing

  const nextMonth = new Date();
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const later = await credits.wallet(orgA.id, acme, adminPersonId, nextMonth);
  expect(later.balance).toBe(102);
  expect((await credits.wallet(orgA.id, acme, adminPersonId, nextMonth)).balance).toBe(102);
  await c.put(`${wallet()}/recharge`, { monthlyCredits: 0 }, admin);
});

it("limits a Member with an Allocation until the Account Owner approves more", async () => {
  await grant(1000);

  const limit = await c.put(
    `${wallet()}/allocations/${dee.personId}`,
    { monthlyLimit: 6 },
    ben.accessToken,
  );
  expect(limit.statusCode).toBe(200);
  expect((await c.get(wallet(), dee.accessToken)).json()).toMatchObject({
    mine: { monthlyLimit: 6, remaining: 6 },
  });
  expect((await reserve(dee.accessToken, 0, 9, "10:00", "11:00")).statusCode).toBe(201); // 4
  expect((await reserve(dee.accessToken, 1, 9, "10:00", "11:00")).statusCode).toBe(402); // 4 > 2 left

  const asked = await c.post(
    `${wallet()}/credit-requests`,
    { amount: 4, reason: "Workshop" },
    dee.accessToken,
  );
  expect(asked.statusCode).toBe(201);
  const requestId = (asked.json() as { id: string }).id;
  expect(
    (await c.post(`${wallet()}/credit-requests/${requestId}/approve`, {}, dee.accessToken))
      .statusCode,
  ).toBe(403);
  const approved = await c.post(
    `${wallet()}/credit-requests/${requestId}/approve`,
    {},
    ben.accessToken,
  );
  expect(approved.json()).toMatchObject({ status: "approved", amount: 4 });
  expect(
    (await c.post(`${wallet()}/credit-requests/${requestId}/reject`, {}, ben.accessToken))
      .statusCode,
  ).toBe(409);
  expect((await reserve(dee.accessToken, 1, 9, "10:00", "11:00")).statusCode).toBe(201);
  expect((await c.get(wallet(), dee.accessToken)).json()).toMatchObject({ mine: { remaining: 2 } });
});

it("lets the Account Owner reject a request and remove a limit", async () => {
  const asked = await c.post(`${wallet()}/credit-requests`, { amount: 3 }, dee.accessToken);
  const id = (asked.json() as { id: string }).id;
  expect(
    (await c.post(`${wallet()}/credit-requests/${id}/reject`, {}, ben.accessToken)).json(),
  ).toMatchObject({
    status: "rejected",
  });
  expect(
    (await c.get(`${wallet()}/credit-requests?status=pending`, ben.accessToken)).json(),
  ).toEqual([]);
  expect(
    (
      await c.put(
        `${wallet()}/allocations/${dee.personId}`,
        { monthlyLimit: null },
        ben.accessToken,
      )
    ).statusCode,
  ).toBe(200);
  expect((await reserve(dee.accessToken, 2, 9, "10:00", "12:00")).statusCode).toBe(201);
});

it("does not limit the Account Owner, and only the owner or staff set limits", async () => {
  const own = await c.put(
    `${wallet()}/allocations/${ben.personId}`,
    { monthlyLimit: 1 },
    ben.accessToken,
  );
  expect(own.statusCode).toBe(400);
  expect(
    (await c.post(`${wallet()}/credit-requests`, { amount: 1 }, ben.accessToken)).statusCode,
  ).toBe(400);
  const byMember = await c.put(
    `${wallet()}/allocations/${ana.personId}`,
    { monthlyLimit: 1 },
    ana.accessToken,
  );
  expect(byMember.statusCode).toBe(403);
  const byStaff = await c.put(
    `${wallet()}/allocations/${ana.personId}`,
    { monthlyLimit: 50 },
    admin,
  );
  expect(byStaff.statusCode).toBe(200);
  const list = (await c.get(`${wallet()}/allocations`, ben.accessToken)).json() as {
    personId: string;
    monthlyLimit: number | null;
  }[];
  expect(list.find((m) => m.personId === ana.personId)?.monthlyLimit).toBe(50);
  expect((await c.get(`${wallet()}/allocations`, ana.accessToken)).statusCode).toBe(403);
});

it("shows members their own movements and the owner all of them", async () => {
  const entries = async (accessToken: string) =>
    (await c.get(`${wallet()}/entries?limit=200`, accessToken)).json() as {
      personId: string | null;
    }[];
  const mine = await entries(ana.accessToken);
  expect(mine.length).toBeGreaterThan(0);
  expect(mine.every((e) => e.personId === ana.personId)).toBe(true);
  const all = await entries(ben.accessToken);
  expect(all.length).toBeGreaterThan(mine.length);
  expect((await entries(admin)).length).toBe(all.length);
});

it("keeps wallets private to their account and organization", async () => {
  expect((await c.get(wallet(), cy.accessToken)).statusCode).toBe(403); // another account's member
  expect((await c.get(wallet(globex), ana.accessToken)).statusCode).toBe(403);
  expect((await c.get(wallet(), adminB)).statusCode).toBe(403); // staff of another organization
  expect(
    (await c.get(`/organizations/${orgB.id}/client-accounts/${acme}/wallet`, adminB)).statusCode,
  ).toBe(404);
  expect((await reserve(cy.accessToken, 0, 10, "10:00", "11:00")).statusCode).toBe(403);
  expect((await c.get(wallet(globex), cy.accessToken)).statusCode).toBe(200);
  expect(await balance(cy.accessToken, globex)).toBe(0);
});

it("audits adjustments, allocations and decisions", async () => {
  const actions = (await handle.db.auditRecords.findMany()).map((r) => r.action);
  for (const action of [
    "wallet.adjusted",
    "wallet.recharge_set",
    "allocation.set",
    "credit_request.created",
    "credit_request.approved",
    "credit_request.rejected",
  ])
    expect(actions).toContain(action);
});

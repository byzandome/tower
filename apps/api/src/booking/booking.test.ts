import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { BookingService } from "./booking.service.ts";
import { signAccessPass } from "./access-pass.ts";
import { localParts } from "./local-time.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let booking: BookingService;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminPersonId: string;
let adminB: string;
let reception: string;
let buildingId: string;
let serviceId: string;
let roomId: string;
let hallId: string;
let acme: string;
let globex: string;
let ana: { personId: string; accessToken: string };
let ben: { personId: string; accessToken: string };
let cy: { personId: string; accessToken: string };

const base = () => `/organizations/${orgA.id}`;
const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const at = (offset: number, hhmm: string) => new Date(`${day(offset)}T${hhmm}:00Z`);
const reserve = (
  accessToken: string,
  resourceId: string,
  start: Date,
  end: Date,
  extra: object = {},
) =>
  c.post(
    `${base()}/reservations`,
    {
      resourceId,
      clientAccountId: acme,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      ...extra,
    },
    accessToken,
  );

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
  booking = t.app.get(BookingService);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  const a = await c.onboard(orgA, "admin-a@example.com");
  admin = a.accessToken;
  adminPersonId = a.personId;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
  const receptionRole = await handle.db.orm.public.Roles.create({
    organizationId: orgA.id,
    name: "Reception",
    permissions: ["reservations.validate"],
  });
  reception = (await c.onboard(orgA, "reception@example.com", receptionRole!.id)).accessToken;

  const post = async (url: string, body: unknown) =>
    ((await c.post(url, body, admin)).json() as { id: string }).id;
  buildingId = await post(`${base()}/buildings`, {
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
      pricePerSlotCents: 2,
      minSlots: 1,
      maxSlots: 4,
      advanceDays: 14,
      leadMinutes: 60,
      bufferMinutes: 10,
    },
  });
  await c.put(
    `${base()}/services/${serviceId}/custom-fields`,
    { fields: [{ key: "attendees", label: "Attendees", type: "number", required: true }] },
    admin,
  );
  await c.put(
    `${base()}/services/${serviceId}/cancellation-policy`,
    {
      tiers: [
        { hoursBefore: 24, refundPercent: 100 },
        { hoursBefore: 2, refundPercent: 50 },
      ],
    },
    admin,
  );
  roomId = await post(`${base()}/services/${serviceId}/resources`, { name: "Room A", capacity: 1 });
  hallId = await post(`${base()}/services/${serviceId}/resources`, { name: "Hall", capacity: 10 });

  acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  globex = await post(`${base()}/client-accounts`, { name: "Globex", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [buildingId] }, admin);
  ana = await newMember("ana@example.com", acme);
  ben = await newMember("ben@example.com", acme);
  cy = await newMember("cy@example.com", globex); // Globex is not linked to the building
  await c.put(`${base()}/client-accounts/${acme}/owner`, { personId: ben.personId }, admin);
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

const fields = { fields: { attendees: 4 } };

it("books a slot and prices it from the service", async () => {
  const res = await reserve(ana.accessToken, roomId, at(3, "10:00"), at(3, "11:00"), fields);
  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({ costCents: 4, status: "confirmed", exclusive: true });
});

it("enforces the booking rules", async () => {
  const bad = async (start: Date, end: Date, extra: object = fields) =>
    (await reserve(ana.accessToken, roomId, start, end, extra)).statusCode;
  expect(await bad(at(3, "13:00"), at(3, "13:45"))).toBe(400); // not a multiple of the slot
  expect(await bad(at(3, "13:00"), at(3, "15:30"))).toBe(400); // five slots, max four
  expect(await bad(new Date(Date.now() + 10 * 60_000), new Date(Date.now() + 40 * 60_000))).toBe(
    400,
  ); // too soon
  expect(await bad(at(30, "10:00"), at(30, "11:00"))).toBe(400); // too far ahead
  expect(await bad(at(3, "06:00"), at(3, "07:00"))).toBe(400); // before opening
  expect(await bad(at(3, "19:30"), at(3, "20:30"))).toBe(400); // after closing
  expect(await bad(at(3, "13:00"), at(4, "09:00"))).toBe(400); // crosses days
  expect(await bad(at(3, "13:00"), at(3, "14:00"), {})).toBe(400); // missing required field
  expect(await bad(at(3, "13:00"), at(3, "14:00"), { fields: { attendees: "four" } })).toBe(400);
  expect(await bad(at(3, "13:00"), at(3, "14:00"), { fields: { attendees: 4, secret: 1 } })).toBe(
    400,
  );
  expect(
    (
      await reserve(ana.accessToken, roomId, at(3, "13:00"), at(3, "14:00"), {
        ...fields,
        seats: 2,
      })
    ).statusCode,
  ).toBe(400);
});

it("respects building closures", async () => {
  await c.post(
    `${base()}/buildings/${buildingId}/closures`,
    { day: day(6), reason: "Holiday" },
    admin,
  );
  expect(
    (await reserve(ana.accessToken, roomId, at(6, "10:00"), at(6, "11:00"), fields)).statusCode,
  ).toBe(400);
});

it("only lets Members of an account that serves the building book", async () => {
  expect(
    (
      await reserve(cy.accessToken, roomId, at(4, "10:00"), at(4, "11:00"), {
        ...fields,
        clientAccountId: globex,
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (await reserve(cy.accessToken, roomId, at(4, "10:00"), at(4, "11:00"), fields)).statusCode,
  ).toBe(403); // not Acme's member
  expect((await reserve(adminB, roomId, at(4, "10:00"), at(4, "11:00"), fields)).statusCode).toBe(
    403,
  );
  expect(
    (
      await c.post(
        `/organizations/${orgB.id}/reservations`,
        {
          resourceId: roomId,
          clientAccountId: acme,
          startsAt: at(4, "10:00").toISOString(),
          endsAt: at(4, "11:00").toISOString(),
          ...fields,
        },
        adminB,
      )
    ).statusCode,
  ).toBe(404);
});

it("never double-books an exclusive resource, buffer included, even under concurrency", async () => {
  // Room A is held 10:00-11:00 on day 3, plus a ten-minute buffer.
  expect(
    (await reserve(ben.accessToken, roomId, at(3, "10:30"), at(3, "11:00"), fields)).statusCode,
  ).toBe(409);
  expect(
    (await reserve(ben.accessToken, roomId, at(3, "11:00"), at(3, "11:30"), fields)).statusCode,
  ).toBe(409); // inside the buffer
  expect(
    (await reserve(ben.accessToken, roomId, at(3, "11:10"), at(3, "11:40"), fields)).statusCode,
  ).toBe(201);

  const race = await Promise.all(
    Array.from({ length: 6 }, () =>
      reserve(ben.accessToken, roomId, at(5, "14:00"), at(5, "15:00"), fields),
    ),
  );
  expect(race.filter((r) => r.statusCode === 201)).toHaveLength(1);
  expect(race.filter((r) => r.statusCode === 409)).toHaveLength(5);
});

it("is guarded by PostgreSQL itself, not only by the service", async () => {
  const existing = await handle.db.orm.public.Reservations.where({ resourceId: roomId }).first();
  await expect(
    handle.db.orm.public.Reservations.create({
      ...existing!,
      id: undefined,
      checkedInAt: null,
      fields: {},
    }),
  ).rejects.toThrow();
});

it("counts seats on a shared resource, even under concurrency", async () => {
  expect(
    (
      await reserve(ana.accessToken, hallId, at(7, "10:00"), at(7, "11:00"), {
        ...fields,
        seats: 6,
      })
    ).statusCode,
  ).toBe(201);
  expect(
    (
      await reserve(ben.accessToken, hallId, at(7, "10:30"), at(7, "11:30"), {
        ...fields,
        seats: 5,
      })
    ).statusCode,
  ).toBe(409);
  expect(
    (
      await reserve(ben.accessToken, hallId, at(7, "10:30"), at(7, "11:30"), {
        ...fields,
        seats: 4,
      })
    ).statusCode,
  ).toBe(201);
  expect(
    (
      await reserve(ben.accessToken, hallId, at(7, "10:00"), at(7, "11:00"), {
        ...fields,
        seats: 11,
      })
    ).statusCode,
  ).toBe(400);

  const race = await Promise.all(
    Array.from({ length: 4 }, () =>
      reserve(ben.accessToken, hallId, at(8, "10:00"), at(8, "11:00"), { ...fields, seats: 4 }),
    ),
  );
  expect(race.filter((r) => r.statusCode === 201)).toHaveLength(2);
});

it("shows busy intervals without names, only to people tied to the organization", async () => {
  const url = `${base()}/resources/${roomId}/busy?from=${at(3, "00:00").toISOString()}&to=${at(4, "00:00").toISOString()}`;
  const res = await c.get(url, ben.accessToken);
  expect(res.statusCode).toBe(200);
  expect(JSON.stringify(res.json())).not.toContain("ana");
  expect((res.json() as unknown[]).length).toBeGreaterThanOrEqual(1);
  expect((await c.get(url, adminB)).statusCode).toBe(403);
});

it("refunds by the cancellation tiers and frees the slot", async () => {
  const made = (
    await reserve(ana.accessToken, roomId, at(9, "10:00"), at(9, "11:00"), fields)
  ).json() as { id: string };
  expect(
    (await c.post(`${base()}/reservations/${made.id}/cancel`, {}, cy.accessToken)).statusCode,
  ).toBe(403);
  const cancelled = await c.post(`${base()}/reservations/${made.id}/cancel`, {}, ana.accessToken);
  expect(cancelled.json()).toMatchObject({ status: "cancelled", refundedCents: 4 }); // 100%: days ahead
  expect(
    (await c.post(`${base()}/reservations/${made.id}/cancel`, {}, ana.accessToken)).statusCode,
  ).toBe(409);
  expect(
    (await reserve(ben.accessToken, roomId, at(9, "10:00"), at(9, "11:00"), fields)).statusCode,
  ).toBe(201);

  const start = at(10, "10:00");
  const next = (await reserve(ana.accessToken, roomId, start, at(10, "11:00"), fields)).json() as {
    id: string;
  };
  const threeHours = new Date(start.getTime() - 3 * 3_600_000);
  expect(await booking.cancel(orgA.id, ana.personId, next.id, threeHours)).toMatchObject({
    refundedCents: 2,
  }); // 50%
  const late = (
    await reserve(ana.accessToken, roomId, at(11, "10:00"), at(11, "11:00"), fields)
  ).json() as { id: string };
  const oneHour = new Date(at(11, "10:00").getTime() - 3_600_000);
  expect(await booking.cancel(orgA.id, adminPersonId, late.id, oneHour)).toMatchObject({
    refundedCents: 0,
  }); // staff may cancel
  const started = (
    await reserve(ana.accessToken, roomId, at(12, "10:00"), at(12, "11:00"), fields)
  ).json() as { id: string };
  await expect(
    booking.cancel(orgA.id, ana.personId, started.id, at(12, "10:30")),
  ).rejects.toThrow();
});

it("lets the Account Owner cancel a colleague's reservation", async () => {
  const made = (
    await reserve(ana.accessToken, roomId, at(13, "10:00"), at(13, "11:00"), fields)
  ).json() as { id: string };
  expect(
    (await c.post(`${base()}/reservations/${made.id}/cancel`, {}, ben.accessToken)).statusCode,
  ).toBe(200);
});

it("issues short-lived access passes that reception validates once", async () => {
  const start = at(3, "10:00");
  const [mine] = (await c.get("/me/reservations", ana.accessToken)).json() as {
    id: string;
    startsAt: string;
  }[];
  expect(mine).toBeTruthy();
  const own = (await c.get("/me/reservations", ana.accessToken)).json() as {
    id: string;
    startsAt: string;
    status: string;
  }[];
  const reservation = own.find(
    (r) => r.startsAt === start.toISOString() && r.status === "confirmed",
  )!;
  const passUrl = `${base()}/reservations/${reservation.id}/access-pass`;

  expect((await c.get(passUrl, ben.accessToken)).statusCode).toBe(403); // only the holder gets the code
  const pass = (await c.get(passUrl, ana.accessToken)).json() as { code: string };
  expect(pass.code).toContain(".");

  const validate = (accessToken: string, code: string) =>
    c.post(`${base()}/access-passes/validate`, { code }, accessToken);
  expect((await validate(ana.accessToken, pass.code)).statusCode).toBe(403); // not reception
  expect((await validate(reception, pass.code)).statusCode).toBe(409); // days too early
  expect((await validate(reception, `${pass.code}x`)).statusCode).toBe(400); // forged
  expect((await validate(reception, "garbage")).statusCode).toBe(400);
  expect(
    (await c.post(`/organizations/${orgB.id}/access-passes/validate`, { code: pass.code }, adminB))
      .statusCode,
  ).toBe(400); // other org

  // At the door: a code issued a minute before the slot, scanned as it starts.
  const issued = await booking.issuePass(
    orgA.id,
    ana.personId,
    reservation.id,
    new Date(start.getTime() - 60_000),
  );
  const first = await booking.validatePass(orgA.id, adminPersonId, issued.code, start);
  expect(first).toMatchObject({
    member: "ana",
    resource: "Room A",
    service: "Meeting rooms",
    alreadyCheckedIn: false,
  });
  expect(await booking.validatePass(orgA.id, adminPersonId, issued.code, start)).toMatchObject({
    alreadyCheckedIn: true,
  });
  // An expired code and a code signed with another secret are both refused.
  await expect(
    booking.validatePass(
      orgA.id,
      adminPersonId,
      issued.code,
      new Date(start.getTime() + 10 * 60_000),
    ),
  ).rejects.toThrow();
  const forged = signAccessPass(
    "another-secret",
    reservation.id,
    orgA.id,
    start.getTime() + 60_000,
  );
  await expect(booking.validatePass(orgA.id, adminPersonId, forged, start)).rejects.toThrow();
});

it("refuses a pass for a cancelled reservation", async () => {
  // Day 14 is only within the 14 days ahead once its hour has passed today; day 13 always is.
  const booked = await reserve(ana.accessToken, roomId, at(13, "12:00"), at(13, "13:00"), fields);
  expect(booked.statusCode).toBe(201);
  const made = booked.json() as { id: string };
  await c.post(`${base()}/reservations/${made.id}/cancel`, {}, ana.accessToken);
  expect(
    (await c.get(`${base()}/reservations/${made.id}/access-pass`, ana.accessToken)).statusCode,
  ).toBe(409);
});

it("lists reservations for staff with the permission only", async () => {
  expect((await c.get(`${base()}/reservations?serviceId=${serviceId}`, admin)).statusCode).toBe(
    200,
  );
  expect((await c.get(`${base()}/reservations`, ana.accessToken)).statusCode).toBe(403);
  expect((await c.get("/me/reservations", ana.accessToken)).json()).not.toEqual([]);
});

it("tells each person what they can reserve, and for which account", async () => {
  const services = (await c.get("/me/reservable-services", ana.accessToken)).json();
  expect(services).toMatchObject([
    {
      id: serviceId,
      organizationId: orgA.id,
      name: "Meeting rooms",
      building: { id: buildingId, name: "Torre", timeZone: "UTC" },
      booking: { slotMinutes: 30, pricePerSlotCents: 2 },
      resources: [
        { id: hallId, name: "Hall", capacity: 10 },
        { id: roomId, name: "Room A", capacity: 1 },
      ],
      cancellationPolicy: [{ hoursBefore: 24 }, { hoursBefore: 2 }],
      customFields: [{ key: "attendees", required: true }],
      clientAccounts: [{ id: acme, name: "Acme" }],
    },
  ]);
  // Globex has no building, and working for the Organization is not living there.
  expect((await c.get("/me/reservable-services", cy.accessToken)).json()).toEqual([]);
  expect((await c.get("/me/reservable-services", admin)).json()).toEqual([]);
});

it("shows the free times of a day, and booking agrees with them", async () => {
  type Availability = {
    open: object | null;
    resources: {
      id: string;
      starts: { startsAt: string; ends: { endsAt: string; seatsLeft: number }[] }[];
    }[];
  };
  const url = (on: string) => `${base()}/services/${serviceId}/availability?day=${on}`;
  const free = async (on: string) => (await c.get(url(on), ben.accessToken)).json() as Availability;
  const startsAt = async (offset: number, hhmm: string) =>
    (await free(day(offset))).resources
      .find(({ id }) => id === roomId)!
      .starts.find((s) => s.startsAt === at(offset, hhmm).toISOString())!;

  expect(await free(day(2))).toMatchObject({
    open: { opensAt: "08:00", closesAt: "20:00" },
    timeZone: "UTC",
  });
  expect(
    (await reserve(ana.accessToken, roomId, at(2, "15:00"), at(2, "16:00"), fields)).statusCode,
  ).toBe(201);
  // 14:00 to 14:30 leaves room for the buffer of ten minutes; until 15:00 it does not.
  const before = await startsAt(2, "14:00");
  expect(before.ends).toEqual([{ endsAt: at(2, "14:30").toISOString(), seatsLeft: 1 }]);
  expect((await startsAt(2, "14:30")).ends).toEqual([]);
  expect((await startsAt(2, "15:30")).ends).toEqual([]);
  expect(
    (await reserve(ben.accessToken, roomId, at(2, "14:30"), at(2, "15:00"), fields)).statusCode,
  ).toBe(409);
  expect(
    (await reserve(ben.accessToken, roomId, at(2, "14:00"), at(2, "14:30"), fields)).statusCode,
  ).toBe(201);

  expect(await free(day(6))).toMatchObject({ open: null, resources: [] }); // the closure
  expect((await free(day(30))).resources.every(({ starts }) => starts.length === 0)).toBe(true);
  expect((await c.get(url("2027-02-30"), ben.accessToken)).statusCode).toBe(400);
  for (const outsider of [cy.accessToken, adminB, admin])
    expect((await c.get(url(day(2)), outsider)).statusCode).toBe(403);
});

it("says in my reservations what they are and what cancelling gives back", async () => {
  const mine = (await c.get("/me/reservations", ana.accessToken)).json() as {
    startsAt: string;
    status: string;
  }[];
  const one = mine.find((r) => r.startsAt === at(2, "15:00").toISOString());
  expect(one).toMatchObject({
    service: { name: "Meeting rooms", building: { name: "Torre", timeZone: "UTC" } },
    resource: { name: "Room A" },
    clientAccount: { name: "Acme" },
    cancellable: true,
    refundCents: 4,
  });
  expect(mine.find((r) => r.status === "cancelled")).toMatchObject({
    cancellable: false,
    refundCents: null,
  });
});

it("gives staff one reservation with what was asked, and nobody else", async () => {
  const made = (
    await reserve(ana.accessToken, roomId, at(2, "17:00"), at(2, "17:30"), fields)
  ).json() as { id: string };
  const url = `${base()}/reservations/${made.id}`;
  expect((await c.get(url, admin)).json()).toMatchObject({
    person: { name: "ana", email: "ana@example.com" },
    clientAccount: { name: "Acme" },
    service: { name: "Meeting rooms", customFields: [{ key: "attendees", label: "Attendees" }] },
    fields: { attendees: 4 },
    cancellable: true,
    refundCents: 2,
  });
  expect((await c.get(url, ana.accessToken)).statusCode).toBe(403);
  expect(
    (await c.get(`/organizations/${orgB.id}/reservations/${made.id}`, adminB)).statusCode,
  ).toBe(404);
});

it("finds, filters and adds up the reservations for the table of staff", async () => {
  const table = async (query: string) => {
    const res = await c.get(`${base()}/portfolio/reservations?${query}`, admin);
    expect(res.statusCode).toBe(200);
    return res.json() as {
      total: number;
      rows: { startsAt: string; state: string; person: string; costCents: number }[];
      totals: { costCents: number };
    };
  };
  const on = `from=${day(2)}&to=${day(2)}`;
  const found = await table(`${on}&sort=startsAt`);
  expect(found.rows).toMatchObject([
    { person: "ben", startsAt: at(2, "14:00").toISOString().replace(".000", ""), costCents: 2 },
    { person: "ana", resource: "Room A", building: "Torre", account: "Acme", costCents: 4 },
    { person: "ana", costCents: 2 },
  ]);
  expect(found).toMatchObject({ total: 3, totals: { costCents: 8 } });
  expect((await table(`${on}&q=BEN`)).total).toBe(1);
  expect((await table(`${on}&state=past`)).total).toBe(0);
  const cancelled = await table("state=cancelled");
  expect(cancelled.total).toBeGreaterThan(0);
  expect(cancelled.rows.every((row) => row.state === "cancelled")).toBe(true);
  expect(
    (await table(`serviceId=${serviceId}&buildingId=${buildingId}&limit=1`)).rows,
  ).toHaveLength(1);

  const url = `${base()}/portfolio/reservations`;
  expect((await c.get(url, ana.accessToken)).statusCode).toBe(403);
  expect((await c.get(url, adminB)).statusCode).toBe(403);
  expect(
    (await c.get(`/organizations/${orgB.id}/portfolio/reservations`, adminB)).json(),
  ).toMatchObject({ total: 0 });
});

it("reads wall-clock time in the building's zone", () => {
  expect(localParts("America/Mexico_City", new Date("2026-12-21T05:30:00Z"))).toEqual({
    day: "2026-12-20",
    weekday: 0,
    time: "23:30",
  });
  expect(localParts("Asia/Tokyo", new Date("2026-12-21T05:30:00Z"))).toEqual({
    day: "2026-12-21",
    weekday: 1,
    time: "14:30",
  });
});

it("audits bookings, cancellations and check-ins", async () => {
  const actions = (
    await handle.db.orm.public.AuditRecords.where({ organizationId: orgA.id }).all()
  ).map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "reservation.created",
      "reservation.cancelled",
      "reservation.checked_in",
    ]),
  );
});

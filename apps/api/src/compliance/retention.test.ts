import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import {
  accessRequests,
  auditRecords,
  invitations,
  ledgerEntries,
  notifications,
  reservations,
  serviceRequests,
} from "../db/schema/index.ts";
import { JobsService } from "../jobs/jobs.service.ts";
import { RetentionService } from "./retention.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let retention: RetentionService;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let buildingId: string;
let ana: { personId: string; cookie: string };

const base = () => `/organizations/${orgA.id}`;
const system = { kind: "system" } as const;
const years = (n: number) => new Date(Date.now() + n * 365 * 86_400_000);
const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  retention = t.app.get(RetentionService);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).cookie;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).cookie;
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
  const rooms = await post(`${base()}/services`, {
    buildingId,
    name: "Rooms",
    reservable: true,
    requestable: false,
    booking: {
      slotMinutes: 30,
      creditsPerSlot: 1,
      minSlots: 1,
      maxSlots: 4,
      advanceDays: 14,
      leadMinutes: 0,
      bufferMinutes: 0,
    },
  });
  await c.put(
    `${base()}/services/${rooms}/custom-fields`,
    { fields: [{ key: "plate", label: "Plate", type: "text", required: false }] },
    admin,
  );
  const roomId = await post(`${base()}/services/${rooms}/resources`, { name: "A", capacity: 1 });
  const valet = await post(`${base()}/services`, {
    buildingId,
    name: "Valet",
    reservable: false,
    requestable: true,
  });
  await c.put(
    `${base()}/services/${valet}/custom-fields`,
    { fields: [{ key: "plate", label: "Plate", type: "text", required: false }] },
    admin,
  );
  const acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [buildingId] }, admin);
  await c.post(
    `${base()}/client-accounts/${acme}/invitations`,
    { email: "ana@example.com" },
    admin,
  );
  const accepted = await c.post("/invitations/accept", {
    token: c.tokenFor("ana@example.com"),
    name: "Ana",
    password: PASSWORD,
  });
  ana = {
    personId: (accepted.json() as { personId: string }).personId,
    cookie: await c.signIn("ana@example.com"),
  };
  await c.post(
    `${base()}/client-accounts/${acme}/wallet/adjustments`,
    { amount: 50, note: "x" },
    admin,
  );

  const reserved = await c.post(
    `${base()}/reservations`,
    {
      resourceId: roomId,
      clientAccountId: acme,
      startsAt: `${day(2)}T10:00:00Z`,
      endsAt: `${day(2)}T11:00:00Z`,
      fields: { plate: "1234-ABC" },
    },
    ana.cookie,
  );
  expect(reserved.statusCode).toBe(201);
  const asked = await c.post(
    `${base()}/requests`,
    { serviceId: valet, clientAccountId: acme, note: "Silver car", fields: { plate: "9999-ZZZ" } },
    ana.cookie,
  );
  const requestId = (asked.json() as { id: string }).id;
  await c.post(`${base()}/requests/${requestId}/advance`, {}, admin);
  await c.post(`${base()}/requests/${requestId}/advance`, {}, admin); // delivered
  const walkIn = await c.post("/access-requests", {
    buildingId,
    name: "Walk In",
    email: "walkin@example.com",
  });
  expect(walkIn.statusCode).toBe(202);
  const [pending] = await handle.db
    .select()
    .from(accessRequests)
    .where(eq(accessRequests.email, "walkin@example.com"));
  await c.post(`${base()}/access-requests/${pending!.id}/reject`, {}, admin);
}, 180_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("starts with the defaults and validates a new policy", async () => {
  expect((await c.get(`${base()}/retention/policy`, admin)).json()).toMatchObject({
    notificationsDays: 180,
    accessRequestsDays: 365,
    invitationsDays: 90,
    bookingDetailsMonths: 24,
    auditMonths: null,
  });
  const valid = {
    notificationsDays: 90,
    accessRequestsDays: 180,
    invitationsDays: 30,
    messagesDays: 60,
    bookingDetailsMonths: 12,
    auditMonths: null,
  };
  expect(
    (await c.put(`${base()}/retention/policy`, { ...valid, auditMonths: 6 }, admin)).statusCode,
  ).toBe(400);
  expect(
    (await c.put(`${base()}/retention/policy`, { ...valid, notificationsDays: 5 }, admin))
      .statusCode,
  ).toBe(400);
  expect((await c.put(`${base()}/retention/policy`, valid, ana.cookie)).statusCode).toBe(403);
  const set = await c.put(`${base()}/retention/policy`, valid, admin);
  expect(set.statusCode).toBe(200);
  expect(set.json()).toMatchObject(valid);
  expect((await c.get(`/organizations/${orgB.id}/retention/policy`, adminB)).json()).toMatchObject({
    notificationsDays: 180,
  });
});

it("reports what it would erase without erasing anything", async () => {
  await handle.db.insert(notifications).values({
    organizationId: orgA.id,
    personId: ana.personId,
    kind: "test",
  });
  const res = await c.post(`${base()}/retention/run`, {}, admin);
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ dryRun: true, notifications: 0, reservationDetails: 0 });
  const later = await retention.run(orgA.id, system, { dryRun: true, now: years(3) });
  expect(later).toMatchObject({
    dryRun: true,
    notifications: 3,
    reservationDetails: 1,
    requestDetails: 1,
  });
  const [stillThere] = await handle.db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(eq(notifications.organizationId, orgA.id));
  expect(stillThere!.n).toBe(3);
  expect((await c.post(`${base()}/retention/run`, {}, ana.cookie)).statusCode).toBe(403);
});

it("erases what the policy lets go and keeps what it must keep", async () => {
  const ledgerBefore = await handle.db
    .select({ n: sql<number>`count(*)::int` })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.organizationId, orgA.id));
  const result = await retention.run(orgA.id, system, { dryRun: false, now: years(3) });
  expect(result).toMatchObject({
    dryRun: false,
    notifications: 3, // the one inserted, plus two request updates
    accessRequests: 1,
    reservationDetails: 1,
    requestDetails: 1,
    auditRecords: 0,
  });
  expect(result.invitations).toBeGreaterThan(0);

  const [reservation] = await handle.db
    .select()
    .from(reservations)
    .where(eq(reservations.organizationId, orgA.id));
  expect(reservation).toMatchObject({ fields: {}, status: "confirmed", personId: ana.personId });
  const [request] = await handle.db
    .select()
    .from(serviceRequests)
    .where(eq(serviceRequests.organizationId, orgA.id));
  expect(request).toMatchObject({ fields: {}, note: null, status: "delivered" });
  expect(
    await handle.db.select().from(accessRequests).where(eq(accessRequests.organizationId, orgA.id)),
  ).toEqual([]);
  expect(
    await handle.db.select().from(invitations).where(eq(invitations.organizationId, orgA.id)),
  ).toEqual([]);
  const ledgerAfter = await handle.db
    .select({ n: sql<number>`count(*)::int` })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.organizationId, orgA.id));
  expect(ledgerAfter[0]!.n).toBe(ledgerBefore[0]!.n); // the ledger is financial history

  const [ran] = await handle.db
    .select()
    .from(auditRecords)
    .where(and(eq(auditRecords.organizationId, orgA.id), eq(auditRecords.action, "retention.ran")))
    .limit(1);
  expect(ran).toMatchObject({ actorKind: "system" });
  // A second run finds nothing left to erase.
  expect(await retention.run(orgA.id, system, { dryRun: false, now: years(3) })).toMatchObject({
    notifications: 0,
    reservationDetails: 0,
    requestDetails: 0,
    invitations: 0,
  });
});

it("leaves another organization's data alone", async () => {
  const [other] = await handle.db
    .select({ n: sql<number>`count(*)::int` })
    .from(invitations)
    .where(eq(invitations.organizationId, orgB.id));
  expect(other!.n).toBeGreaterThan(0);
});

it("purges old audit records only when the policy says so, and never the newer ones", async () => {
  const old = (organizationId: string, months: number) => {
    const at = new Date();
    at.setUTCMonth(at.getUTCMonth() - months);
    return {
      organizationId,
      actorKind: "system" as const,
      action: "test.old",
      subjectType: "organization",
      subjectId: organizationId,
      occurredAt: at,
    };
  };
  await handle.db
    .insert(auditRecords)
    .values([old(orgA.id, 30), old(orgA.id, 20), old(orgA.id, 6), old(orgB.id, 30)]);
  const count = async (organizationId: string) =>
    (
      await handle.db
        .select({ n: sql<number>`count(*)::int` })
        .from(auditRecords)
        .where(
          and(eq(auditRecords.organizationId, organizationId), eq(auditRecords.action, "test.old")),
        )
    )[0]!.n;

  // Without a retention period for audit, nothing goes.
  await retention.run(orgA.id, system, { dryRun: false });
  expect(await count(orgA.id)).toBe(3);

  await c.put(
    `${base()}/retention/policy`,
    {
      notificationsDays: 90,
      accessRequestsDays: 180,
      invitationsDays: 30,
      messagesDays: 60,
      bookingDetailsMonths: 12,
      auditMonths: 12,
    },
    admin,
  );
  expect(await retention.run(orgA.id, system, { dryRun: true })).toMatchObject({ auditRecords: 2 });
  expect(await count(orgA.id)).toBe(3);
  expect(await retention.run(orgA.id, system, { dryRun: false })).toMatchObject({
    auditRecords: 2,
  });
  expect(await count(orgA.id)).toBe(1); // the 6-month-old record stays
  expect(await count(orgB.id)).toBe(1); // another organization's too
});

it("keeps the database's own guard on audit records", async () => {
  const run = (statement: string) => handle.pool.query(statement);
  await expect(run("delete from audit_records")).rejects.toThrow(/append-only/);
  await expect(run("update audit_records set action = 'x'")).rejects.toThrow(/append-only/);
  await expect(run("truncate audit_records")).rejects.toThrow(/append-only/);
  // Even with the exception open, nothing younger than a year can be deleted.
  const client = await handle.pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('tower.audit_purge', 'on', true)");
    await expect(
      client.query("delete from audit_records where action = 'retention.ran'"),
    ).rejects.toThrow(/append-only/);
    await client.query("rollback");
    await client.query("begin");
    await client.query("select set_config('tower.audit_purge', 'on', true)");
    await expect(client.query("update audit_records set action = 'x'")).rejects.toThrow(
      /append-only/,
    );
    await client.query("rollback");
  } finally {
    client.release();
  }
});

it("lets the daily job run each organization once a day", async () => {
  // Alpha was purged a moment ago; beta never was.
  expect(await retention.runDue(new Date())).toEqual({ ran: 1 });
  const later = new Date(Date.now() + 2 * 86_400_000);
  expect(await retention.runDue(later)).toEqual({ ran: 2 });
  expect(await retention.runDue(later)).toEqual({ ran: 0 });
  await expect(t.app.get(JobsService).runOnce(later)).resolves.toBeUndefined();
});

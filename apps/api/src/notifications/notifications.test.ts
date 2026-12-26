import { afterAll, beforeAll, expect, it, type MockInstance, vi } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { JobsService } from "../jobs/jobs.service.ts";
import type { PushProvider } from "./push-provider.ts";
import { RemindersService } from "./reminders.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let towerId: string;
let annexId: string;
let acme: string;
let globex: string;
let ana: { personId: string; accessToken: string };
let ben: { personId: string; accessToken: string };
let cy: { personId: string; accessToken: string };
let push: PushProvider;
let send: MockInstance<PushProvider["send"]>;

const base = () => `/organizations/${orgA.id}`;
type Item = { kind: string; readAt: string | null; data: Record<string, string>; id: string };
const inbox = async (accessToken: string, query = "") =>
  (await c.get(`/me/notifications${query}`, accessToken)).json() as Item[];

async function newMember(email: string, account: string) {
  await c.post(`${base()}/client-accounts/${account}/invitations`, { email }, admin);
  const res = await c.accept(email);
  return {
    personId: (res.json() as { personId: string }).personId,
    accessToken: await c.signIn(email),
  };
}
const publish = async (body: object) => {
  const draft = await c.post(`${base()}/news`, body, admin);
  const id = (draft.json() as { id: string }).id;
  return { id, res: await c.post(`${base()}/news/${id}/publish`, {}, admin) };
};

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  push = t.app.push;
  send = vi.spyOn(push, "send");
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).accessToken;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
  const post = async (url: string, body: unknown) =>
    ((await c.post(url, body, admin)).json() as { id: string }).id;
  towerId = await post(`${base()}/buildings`, { name: "Tower", type: "office", timeZone: "UTC" });
  annexId = await post(`${base()}/buildings`, { name: "Annex", type: "office", timeZone: "UTC" });
  acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  globex = await post(`${base()}/client-accounts`, { name: "Globex", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [towerId] }, admin);
  await c.put(`${base()}/client-accounts/${globex}/buildings`, { buildingIds: [annexId] }, admin);
  ana = await newMember("ana@example.com", acme);
  ben = await newMember("ben@example.com", acme);
  cy = await newMember("cy@example.com", globex);
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("keeps drafts private and lets only content managers write", async () => {
  expect(
    (await c.post(`${base()}/news`, { title: "Hi", body: "x" }, ana.accessToken)).statusCode,
  ).toBe(403);
  expect((await c.post(`${base()}/news`, { title: "", body: "x" }, admin)).statusCode).toBe(400);
  expect(
    (await c.post(`${base()}/news`, { title: "Hi", body: "x", buildingId: orgB.id }, admin))
      .statusCode,
  ).toBe(404);
  const draft = await c.post(`${base()}/news`, { title: "Draft", body: "Not yet" }, admin);
  expect(draft.statusCode).toBe(201);
  expect((await c.get("/me/news", ana.accessToken)).json()).toEqual([]);
  expect((await c.get(`${base()}/news`, admin)).json()).toHaveLength(1);
  expect((await c.get(`${base()}/news`, adminB)).statusCode).toBe(403);
});

it("publishes once, to the members of the building only", async () => {
  const { id, res } = await publish({
    title: "Lift works",
    body: "Out of order",
    buildingId: towerId,
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ notified: 2 });
  expect((await c.post(`${base()}/news/${id}/publish`, {}, admin)).statusCode).toBe(409);
  expect((await inbox(ana.accessToken)).map((n) => n.kind)).toEqual(["news.published"]);
  expect(await inbox(cy.accessToken)).toEqual([]);
  expect(((await c.get("/me/news", ana.accessToken)).json() as unknown[]).length).toBe(1);
  expect(((await c.get("/me/news", cy.accessToken)).json() as unknown[]).length).toBe(0);
  const moved = await c.put(
    `${base()}/news/${id}`,
    { title: "x", body: "y", buildingId: annexId },
    admin,
  );
  expect(moved.statusCode).toBe(409);
  const reworded = await c.put(
    `${base()}/news/${id}`,
    { title: "Lift works (updated)", body: "Back on Friday", buildingId: towerId },
    admin,
  );
  expect(reworded.statusCode).toBe(200);
});

it("sends news for all buildings to everybody, pinned first, and archives it", async () => {
  const { id } = await publish({ title: "Holiday hours", body: "Closed Monday", pinned: true });
  const mine = (await c.get("/me/news", ana.accessToken)).json() as {
    title: string;
    organization: string;
  }[];
  expect(mine.map((p) => p.title)).toEqual(["Holiday hours", "Lift works (updated)"]);
  expect(mine[0]!.organization).toBe("alpha");
  expect(((await c.get("/me/news", cy.accessToken)).json() as unknown[]).length).toBe(1);
  expect((await c.post(`${base()}/news/${id}/archive`, {}, admin)).statusCode).toBe(200);
  expect((await c.post(`${base()}/news/${id}/archive`, {}, admin)).statusCode).toBe(409);
  expect(((await c.get("/me/news", cy.accessToken)).json() as unknown[]).length).toBe(0);
});

it("works through the inbox: unread, read, read all, and nobody else's", async () => {
  expect((await c.get("/me/notifications/unread-count", ana.accessToken)).json()).toEqual({
    unread: 2,
  });
  const [first] = await inbox(ana.accessToken, "?unread=true&limit=1");
  expect(first!.readAt).toBeNull();
  const read = await c.post(`/me/notifications/${first!.id}/read`, {}, ana.accessToken);
  expect(read.json()).toMatchObject({ id: first!.id });
  expect((await c.get("/me/notifications/unread-count", ana.accessToken)).json()).toEqual({
    unread: 1,
  });
  expect(
    (await c.post(`/me/notifications/${first!.id}/read`, {}, ben.accessToken)).statusCode,
  ).toBe(404);
  expect((await c.post("/me/notifications/read-all", {}, ana.accessToken)).json()).toEqual({
    marked: 1,
  });
  expect((await c.get("/me/notifications/unread-count", ana.accessToken)).json()).toEqual({
    unread: 0,
  });
  expect(await inbox(ana.accessToken, "?unread=true")).toEqual([]);
});

it("pushes to registered devices, honours preferences and drops dead tokens", async () => {
  expect(
    (await c.put("/me/devices", { platform: "ios", token: "ios-token-ana-1" }, ana.accessToken))
      .statusCode,
  ).toBe(200);
  await c.put("/me/devices", { platform: "android", token: "android-token-ben" }, ben.accessToken);
  expect(
    (await c.put("/me/devices", { platform: "web", token: "whatever-token" }, ana.accessToken))
      .statusCode,
  ).toBe(400);
  await c.put("/me/notification-preferences", { push: false, email: true }, ben.accessToken);
  expect((await c.get("/me/notification-preferences", ben.accessToken)).json()).toEqual({
    push: false,
    email: true,
  });
  expect((await c.get("/me/notification-preferences", ana.accessToken)).json()).toEqual({
    push: true,
    email: false,
  });

  send.mockClear();
  t.mails.length = 0;
  const { id } = await publish({ title: "Roof party", body: "Friday 6pm", buildingId: towerId });
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(
    {
      platform: "ios",
      token: "ios-token-ana-1",
      id: expect.any(String),
      personId: ana.personId,
      locale: "en",
      createdAt: expect.any(Date),
    },
    expect.objectContaining({
      title: "Roof party",
      data: expect.objectContaining({
        newsPostId: id,
        kind: "news.published",
        messageId: expect.any(String),
      }),
    }),
  );
  await vi.waitFor(() =>
    expect(t.mails.some((m) => m.to === "ben@example.com" && m.subject === "Roof party")).toBe(
      true,
    ),
  );
  expect(t.mails.some((m) => m.to === "ana@example.com" && m.subject === "Roof party")).toBe(false);

  // The provider says the token is dead: it is not used again.
  send.mockResolvedValueOnce("invalid");
  await publish({ title: "Second", body: "again", buildingId: towerId });
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await vi.waitFor(async () => {
    const left = await handle.db.pushDevices.findMany({ where: { token: "ios-token-ana-1" } });
    expect(left).toEqual([]);
  });
});

it("moves a device token to the person who registers it last, and removes it", async () => {
  await c.put("/me/devices", { platform: "ios", token: "shared-phone-token" }, ana.accessToken);
  await c.put("/me/devices", { platform: "ios", token: "shared-phone-token" }, ben.accessToken);
  send.mockClear();
  await c.put("/me/notification-preferences", { push: true, email: false }, ben.accessToken);
  await publish({ title: "Phone", body: "check", buildingId: towerId });
  await vi.waitFor(() => expect(send).toHaveBeenCalled());
  const tokens = send.mock.calls.map((call) => call[0] as { token: string; personId?: string });
  expect(tokens.filter((d) => d.token === "shared-phone-token")).toHaveLength(1);
  expect((await c.del("/me/devices/shared-phone-token", ana.accessToken)).statusCode).toBe(204);
});

it("tells a member when their request moves", async () => {
  const post = async (url: string, body: unknown) =>
    ((await c.post(url, body, admin)).json() as { id: string }).id;
  const serviceId = await post(`${base()}/services`, {
    buildingId: towerId,
    name: "Valet",
    reservable: false,
    requestable: true,
  });
  const created = await c.post(
    `${base()}/requests`,
    { serviceId, clientAccountId: acme },
    ana.accessToken,
  );
  const requestId = (created.json() as { id: string }).id;
  await c.post(`${base()}/requests/${requestId}/advance`, {}, admin);
  await vi.waitFor(async () =>
    expect((await inbox(ana.accessToken)).some((n) => n.kind === "request.advanced")).toBe(true),
  );
  await c.post(`${base()}/requests/${requestId}/advance`, {}, admin);
  await vi.waitFor(async () => {
    const items = await inbox(ana.accessToken);
    expect(items.find((n) => n.kind === "request.delivered")?.data).toMatchObject({
      requestId,
      state: "Delivered",
    });
  });
});

it("reminds once before a reservation starts and once before it ends", async () => {
  const post = async (url: string, body: unknown) =>
    ((await c.post(url, body, admin)).json() as { id: string }).id;
  const serviceId = await post(`${base()}/services`, {
    buildingId: towerId,
    name: "Rooms",
    reservable: true,
    requestable: false,
    booking: {
      slotMinutes: 30,
      creditsPerSlot: 0,
      minSlots: 1,
      maxSlots: 4,
      advanceDays: 14,
      leadMinutes: 0,
      bufferMinutes: 0,
    },
  });
  const resourceId = await post(`${base()}/services/${serviceId}/resources`, {
    name: "Room",
    capacity: 1,
  });
  const now = new Date("2030-01-01T10:00:00Z");
  const minutes = (m: number) => new Date(now.getTime() + m * 60_000);
  const row = (startMin: number, endMin: number) => ({
    organizationId: orgA.id,
    serviceId,
    resourceId,
    clientAccountId: acme,
    personId: ana.personId,
    startsAt: minutes(startMin),
    endsAt: minutes(endMin),
    blockedUntil: minutes(endMin),
    creditsCost: 0,
    exclusive: false,
  });
  const [soon, later, running, cancelled] = await handle.db.reservations.createManyAndReturn({
    data: [
      row(10, 40), // starts within 15 minutes
      row(120, 150), // not yet
      row(-20, 5), // running, ends within 10 minutes
      { ...row(5, 35), status: "cancelled" as const },
    ],
  });

  const reminders = t.app.get(RemindersService);
  expect(await reminders.sendDue(now)).toEqual({ starting: 1, ending: 1 });
  expect(await reminders.sendDue(now)).toEqual({ starting: 0, ending: 0 });
  const kinds = (await inbox(ana.accessToken)).map((n) => `${n.kind}:${n.data.reservationId}`);
  expect(kinds).toContain(`reservation.starting:${soon!.id}`);
  expect(kinds).toContain(`reservation.ending:${running!.id}`);
  expect(kinds.join()).not.toContain(later!.id);
  expect(kinds.join()).not.toContain(cancelled!.id);

  // Later the second one comes into range.
  expect(await reminders.sendDue(minutes(110))).toEqual({ starting: 1, ending: 0 });
});

it("runs every job in a round without letting one failure stop the others", async () => {
  const jobs = t.app.get(JobsService);
  const reminders = vi
    .spyOn(t.app.get(RemindersService), "sendDue")
    .mockRejectedValueOnce(new Error("boom"));
  await expect(jobs.runOnce()).resolves.toBeUndefined();
  expect(reminders).toHaveBeenCalledTimes(1);
});

it("audits publishing and archiving", async () => {
  const actions = (await handle.db.auditRecords.findMany()).map((r) => r.action);
  for (const action of ["news.created", "news.updated", "news.published", "news.archived"])
    expect(actions).toContain(action);
});

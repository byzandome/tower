import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { auditRecords, catalogItems, resources, roles } from "../db/schema/index.ts";
import { CatalogService } from "./catalog.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let viewer: string;
let buildingId: string;
let buildingB: string;
let roomsId: string;
let kitchenId: string;

const base = () => `/organizations/${orgA.id}/services`;
const booking = {
  slotMinutes: 30,
  creditsPerSlot: 2,
  minSlots: 1,
  maxSlots: 4,
  advanceDays: 14,
  leadMinutes: 60,
  bufferMinutes: 10,
};

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).cookie;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).cookie;
  const [viewerRole] = await handle.db
    .insert(roles)
    .values({ organizationId: orgA.id, name: "Viewer", permissions: ["catalog.view"] })
    .returning();
  viewer = (await c.onboard(orgA, "viewer@example.com", viewerRole!.id)).cookie;

  const building = (name: string, timeZone: string) => ({ name, type: "office", timeZone });
  buildingId = (
    (
      await c.post(
        `/organizations/${orgA.id}/buildings`,
        building("Torre", "America/Mexico_City"),
        admin,
      )
    ).json() as { id: string }
  ).id;
  buildingB = (
    (
      await c.post(`/organizations/${orgB.id}/buildings`, building("Otra", "UTC"), adminB)
    ).json() as { id: string }
  ).id;

  const rooms = await c.post(
    base(),
    { buildingId, name: "Meeting rooms", reservable: true, requestable: false, booking },
    admin,
  );
  expect(rooms.statusCode).toBe(201);
  roomsId = (rooms.json() as { id: string }).id;
  const kitchen = await c.post(
    base(),
    { buildingId, name: "Cafeteria", reservable: false, requestable: true },
    admin,
  );
  expect(kitchen.statusCode).toBe(201);
  kitchenId = (kitchen.json() as { id: string }).id;
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("validates what a service is", async () => {
  const bad = (body: object) => c.post(base(), { buildingId, name: "X", ...body }, admin);
  expect((await bad({ reservable: false, requestable: false })).statusCode).toBe(400);
  expect((await bad({ reservable: true, requestable: false })).statusCode).toBe(400);
  expect(
    (await bad({ reservable: true, requestable: false, booking: { ...booking, maxSlots: 0 } }))
      .statusCode,
  ).toBe(400);
  expect(
    (await bad({ reservable: false, requestable: true, name: "Meeting rooms" })).statusCode,
  ).toBe(409);
  expect(
    (
      await c.post(
        base(),
        { buildingId: buildingB, name: "Y", reservable: false, requestable: true },
        admin,
      )
    ).statusCode,
  ).toBe(404);
});

it("keeps the catalog inside the Organization and behind permissions", async () => {
  expect((await c.get(base(), viewer)).statusCode).toBe(200);
  expect(
    (await c.post(base(), { buildingId, name: "Z", reservable: false, requestable: true }, viewer))
      .statusCode,
  ).toBe(403);
  expect((await c.get(base(), adminB)).statusCode).toBe(403);
  expect((await c.get(`/organizations/${orgB.id}/services/${roomsId}`, adminB)).statusCode).toBe(
    404,
  );
  const list = (await c.get(`${base()}?buildingId=${buildingId}`, admin)).json() as {
    name: string;
  }[];
  expect(list.map((s) => s.name)).toEqual(["Cafeteria", "Meeting rooms"]);
});

it("updates booking rules", async () => {
  const res = await c.put(
    `${base()}/${roomsId}`,
    {
      name: "Meeting rooms",
      reservable: true,
      requestable: false,
      booking: { ...booking, creditsPerSlot: 3 },
    },
    admin,
  );
  expect(res.json()).toMatchObject({ creditsPerSlot: 3, slotMinutes: 30 });
});

it("adds resources only to reservable services, and the schema refuses another Organization's", async () => {
  expect(
    (await c.post(`${base()}/${roomsId}/resources`, { name: "Room A", capacity: 8 }, admin))
      .statusCode,
  ).toBe(201);
  expect(
    (await c.post(`${base()}/${roomsId}/resources`, { name: "Room A", capacity: 8 }, admin))
      .statusCode,
  ).toBe(409);
  expect(
    (await c.post(`${base()}/${roomsId}/resources`, { name: "Zero", capacity: 0 }, admin))
      .statusCode,
  ).toBe(400);
  expect(
    (await c.post(`${base()}/${kitchenId}/resources`, { name: "Table", capacity: 1 }, admin))
      .statusCode,
  ).toBe(400);
  await expect(
    handle.db
      .insert(resources)
      .values({ organizationId: orgB.id, serviceId: roomsId, name: "Sneaky", capacity: 1 }),
  ).rejects.toThrow();
  const detail = (await c.get(`${base()}/${roomsId}`, admin)).json() as {
    resources: { id: string; name: string }[];
  };
  const room = detail.resources[0]!;
  const off = await c.put(
    `${base()}/${roomsId}/resources/${room.id}`,
    { name: "Room A", capacity: 8, active: false },
    admin,
  );
  expect(off.json()).toMatchObject({ active: false });
});

it("sets a cancellation policy that never refunds less for earlier cancellations", async () => {
  const tiers = (list: object[]) =>
    c.put(`${base()}/${roomsId}/cancellation-policy`, { tiers: list }, admin);
  expect(
    (
      await tiers([
        { hoursBefore: 24, refundPercent: 100 },
        { hoursBefore: 2, refundPercent: 50 },
      ])
    ).statusCode,
  ).toBe(200);
  expect(
    (
      await tiers([
        { hoursBefore: 24, refundPercent: 20 },
        { hoursBefore: 2, refundPercent: 50 },
      ])
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await tiers([
        { hoursBefore: 2, refundPercent: 50 },
        { hoursBefore: 2, refundPercent: 10 },
      ])
    ).statusCode,
  ).toBe(400);
  expect((await tiers([{ hoursBefore: 2, refundPercent: 150 }])).statusCode).toBe(400);
  const detail = (await c.get(`${base()}/${roomsId}`, admin)).json() as {
    cancellationPolicy: { hoursBefore: number }[];
  };
  expect(detail.cancellationPolicy.map((x) => x.hoursBefore)).toEqual([2, 24]);
  expect(
    (await c.put(`${base()}/${kitchenId}/cancellation-policy`, { tiers: [] }, admin)).statusCode,
  ).toBe(400);
});

it("stores custom fields in order and checks select options", async () => {
  const put = (fields: object[]) =>
    c.put(`${base()}/${kitchenId}/custom-fields`, { fields }, admin);
  expect(
    (
      await put([
        { key: "allergies", label: "Allergies", type: "text" },
        { key: "size", label: "Size", type: "select", options: ["S", "L"], required: true },
      ])
    ).statusCode,
  ).toBe(200);
  expect((await put([{ key: "size", label: "Size", type: "select" }])).statusCode).toBe(400);
  expect((await put([{ key: "Bad Key", label: "x", type: "text" }])).statusCode).toBe(400);
  expect(
    (
      await put([
        { key: "a", label: "x", type: "text" },
        { key: "a", label: "y", type: "text" },
      ])
    ).statusCode,
  ).toBe(400);
  expect((await put([{ key: "allergies", label: "Allergies", type: "text" }])).statusCode).toBe(
    200,
  );
});

it("manages catalog items with daily stock that refills at the building's local midnight", async () => {
  const catalog = t.app.get(CatalogService);
  expect(
    (await c.post(`${base()}/${roomsId}/items`, { name: "Nope", priceCredits: 1 }, admin))
      .statusCode,
  ).toBe(400);
  const created = await c.post(
    `${base()}/${kitchenId}/items`,
    { name: "Soup", priceCredits: 3, dailyStock: 5 },
    admin,
  );
  expect(created.statusCode).toBe(201);
  const item = created.json() as { id: string; stockRemaining: number };
  expect(item.stockRemaining).toBe(5);
  expect(
    (
      await c.post(`${base()}/${kitchenId}/items`, { name: "Water", priceCredits: 0 }, admin)
    ).json(),
  ).toMatchObject({ dailyStock: null, stockRemaining: null });
  expect(
    (await c.post(`${base()}/${kitchenId}/items`, { name: "Soup", priceCredits: 1 }, admin))
      .statusCode,
  ).toBe(409);
  expect(
    (await c.post(`${base()}/${kitchenId}/items`, { name: "Bad", priceCredits: -1 }, admin))
      .statusCode,
  ).toBe(400);

  // Simulate a day of sales, then check the reset follows the Building's own calendar.
  await handle.db
    .update(catalogItems)
    .set({ stockRemaining: 1 })
    .where(eq(catalogItems.id, item.id));
  const now = new Date();
  expect(await catalog.resetDueStock(now)).toBe(0); // same local day: untouched
  const tomorrow = new Date(now.getTime() + 36 * 3600 * 1000);
  expect(await catalog.resetDueStock(tomorrow)).toBe(1);
  const [after] = await handle.db.select().from(catalogItems).where(eq(catalogItems.id, item.id));
  expect(after?.stockRemaining).toBe(5);
  expect(await catalog.resetDueStock(tomorrow)).toBe(0); // idempotent

  // Changing the daily amount refills; unlimited clears the counters.
  const updated = await c.put(
    `${base()}/${kitchenId}/items/${item.id}`,
    { name: "Soup", priceCredits: 3, dailyStock: 8 },
    admin,
  );
  expect(updated.json()).toMatchObject({ dailyStock: 8, stockRemaining: 8 });
  const unlimited = await c.put(
    `${base()}/${kitchenId}/items/${item.id}`,
    { name: "Soup", priceCredits: 3, dailyStock: null },
    admin,
  );
  expect(unlimited.json()).toMatchObject({
    dailyStock: null,
    stockRemaining: null,
    lastResetOn: null,
  });
});

it("audits every change", async () => {
  const actions = (
    await handle.db.select().from(auditRecords).where(eq(auditRecords.organizationId, orgA.id))
  ).map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "service.created",
      "service.updated",
      "resource.created",
      "resource.updated",
      "service.cancellation_policy_changed",
      "service.custom_fields_changed",
      "catalog_item.created",
      "catalog_item.updated",
    ]),
  );
});

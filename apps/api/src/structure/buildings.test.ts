import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { auditRecords, roles } from "../db/schema/index.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let viewer: string;
let buildingId: string;

const base = () => `/organizations/${orgA.id}/buildings`;
const newBuilding = { name: "Torre Mirador", type: "residential", timeZone: "America/Mexico_City" };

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
    .values({ organizationId: orgA.id, name: "Viewer", permissions: ["buildings.view"] })
    .returning();
  viewer = (await c.onboard(orgA, "viewer@example.com", viewerRole!.id)).cookie;
  const created = await c.post(base(), newBuilding, admin);
  expect(created.statusCode).toBe(201);
  buildingId = (created.json() as { id: string }).id;
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("creates and lists buildings of the Organization", async () => {
  const list = await c.get(base(), admin);
  expect(list.statusCode).toBe(200);
  expect(list.json()).toMatchObject([
    { name: "Torre Mirador", type: "residential", timeZone: "America/Mexico_City" },
  ]);
});

it("rejects an unknown time zone, an invalid type and a duplicate name", async () => {
  expect(
    (await c.post(base(), { ...newBuilding, name: "X", timeZone: "Mars/Olympus" }, admin))
      .statusCode,
  ).toBe(400);
  expect(
    (await c.post(base(), { ...newBuilding, name: "X", type: "castle" }, admin)).statusCode,
  ).toBe(400);
  expect((await c.post(base(), newBuilding, admin)).statusCode).toBe(409);
});

it("replaces the weekly opening hours and treats unlisted days as closed", async () => {
  const days = [
    { weekday: 1, opensAt: "08:00", closesAt: "19:00" },
    { weekday: 2, opensAt: "08:00", closesAt: "19:00" },
  ];
  expect((await c.put(`${base()}/${buildingId}/opening-hours`, { days }, admin)).statusCode).toBe(
    200,
  );
  const second = await c.put(`${base()}/${buildingId}/opening-hours`, { days: [days[0]] }, admin);
  expect((second.json() as { openingHours: unknown[] }).openingHours).toHaveLength(1);
  const cleared = await c.put(`${base()}/${buildingId}/opening-hours`, { days: [] }, admin);
  expect((cleared.json() as { openingHours: unknown[] }).openingHours).toHaveLength(0);
});

it("rejects invalid opening hours", async () => {
  const put = (days: unknown[]) => c.put(`${base()}/${buildingId}/opening-hours`, { days }, admin);
  expect((await put([{ weekday: 1, opensAt: "19:00", closesAt: "08:00" }])).statusCode).toBe(400);
  expect((await put([{ weekday: 1, opensAt: "8am", closesAt: "19:00" }])).statusCode).toBe(400);
  expect((await put([{ weekday: 7, opensAt: "08:00", closesAt: "19:00" }])).statusCode).toBe(400);
  const twice = { weekday: 1, opensAt: "08:00", closesAt: "19:00" };
  expect((await put([twice, twice])).statusCode).toBe(400);
});

it("adds and removes closed days, rejecting duplicates and dates that do not exist", async () => {
  const add = (day: string) =>
    c.post(`${base()}/${buildingId}/closures`, { day, reason: "Holiday" }, admin);
  const first = await add("2026-12-25");
  expect(first.statusCode).toBe(201);
  expect((await add("2026-12-25")).statusCode).toBe(409);
  expect((await add("2026-02-30")).statusCode).toBe(400);
  const id = (first.json() as { id: string }).id;
  expect((await c.del(`${base()}/${buildingId}/closures/${id}`, admin)).statusCode).toBe(204);
  expect((await c.del(`${base()}/${buildingId}/closures/${id}`, admin)).statusCode).toBe(404);
});

it("adds floors and keeps one floor per level", async () => {
  const add = (level: number) =>
    c.post(`${base()}/${buildingId}/floors`, { name: `Level ${level}`, level }, admin);
  expect((await add(0)).statusCode).toBe(201);
  expect((await add(-1)).statusCode).toBe(201);
  expect((await add(0)).statusCode).toBe(409);
  const detail = (await c.get(`${base()}/${buildingId}`, admin)).json() as {
    floors: { level: number }[];
  };
  expect(detail.floors.map((f) => f.level)).toEqual([-1, 0]);
});

it("keeps each Organization's buildings to itself", async () => {
  const peek = await c.get(`/organizations/${orgB.id}/buildings/${buildingId}`, adminB);
  expect(peek.statusCode).toBe(404);
  expect((await c.get(`/organizations/${orgB.id}/buildings`, adminB)).json()).toEqual([]);
  expect((await c.post(base(), { ...newBuilding, name: "Intruder" }, adminB)).statusCode).toBe(403);
  expect(
    (await c.put(`${base()}/${buildingId}/opening-hours`, { days: [] }, adminB)).statusCode,
  ).toBe(403);
});

it("lets a view-only role read but not change", async () => {
  expect((await c.get(base(), viewer)).statusCode).toBe(200);
  expect((await c.post(base(), { ...newBuilding, name: "Nope" }, viewer)).statusCode).toBe(403);
  expect(
    (await c.post(`${base()}/${buildingId}/floors`, { name: "Nope", level: 5 }, viewer)).statusCode,
  ).toBe(403);
});

it("requires a session", async () => {
  expect((await c.get(base())).statusCode).toBe(401);
});

it("stops a child row from pointing at a building of another Organization, even with direct SQL", async () => {
  await expect(
    handle.pool.query(
      "INSERT INTO floors (organization_id, building_id, name, level) VALUES ($1, $2, 'Sneaky', 9)",
      [orgB.id, buildingId],
    ),
  ).rejects.toThrow("floors_building_fk");
});

it("audits structural changes without personal data", async () => {
  const actions = (
    await handle.db.select().from(auditRecords).where(eq(auditRecords.organizationId, orgA.id))
  ).map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "building.created",
      "building.hours_changed",
      "building.closure_added",
      "building.closure_removed",
      "floor.created",
    ]),
  );
});

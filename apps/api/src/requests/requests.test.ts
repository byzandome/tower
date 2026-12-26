import { firstValueFrom } from "rxjs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { RequestEvents } from "./request-events.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let orgA: TestOrganization;
let orgB: TestOrganization;
let admin: string;
let adminB: string;
let chef: { personId: string; accessToken: string };
let bartender: { personId: string; accessToken: string };
let serviceId: string;
let valetId: string;
let coffeeId: string;
let sandwichId: string;
let acme: string;
let globex: string;
let ana: { personId: string; accessToken: string };
let ben: { personId: string; accessToken: string };
let cy: { personId: string; accessToken: string };

const base = () => `/organizations/${orgA.id}`;
const order = (accessToken: string, items: object[], extra: object = {}, service = serviceId) =>
  c.post(
    `${base()}/requests`,
    { serviceId: service, clientAccountId: acme, items, ...extra },
    accessToken,
  );
const coffees = (quantity = 1) => [{ catalogItemId: coffeeId, quantity }];
const balance = async () =>
  ((await c.get(`${base()}/client-accounts/${acme}/wallet`, admin)).json() as { balance: number })
    .balance;
const stock = async () => {
  const row = await handle.db.orm.public.CatalogItems.where({ id: coffeeId }).first();
  return row!.stockRemaining;
};
const advance = (id: string, accessToken: string) =>
  c.post(`${base()}/requests/${id}/advance`, {}, accessToken);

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
  orgA = await c.newOrganization("alpha");
  orgB = await c.newOrganization("beta");
  admin = (await c.onboard(orgA, "admin-a@example.com")).accessToken;
  adminB = (await c.onboard(orgB, "admin-b@example.com")).accessToken;
  const kitchen = await handle.db.orm.public.Roles.create({
    organizationId: orgA.id,
    name: "Kitchen",
    permissions: ["requests.fulfil"],
  });
  chef = await c.onboard(orgA, "chef@example.com", kitchen!.id);
  bartender = await c.onboard(orgA, "bar@example.com", kitchen!.id);

  const post = async (url: string, body: unknown) =>
    ((await c.post(url, body, admin)).json() as { id: string }).id;
  const buildingId = await post(`${base()}/buildings`, {
    name: "Torre",
    type: "office",
    timeZone: "UTC",
  });
  serviceId = await post(`${base()}/services`, {
    buildingId,
    name: "Cafeteria",
    reservable: false,
    requestable: true,
  });
  valetId = await post(`${base()}/services`, {
    buildingId,
    name: "Valet",
    reservable: false,
    requestable: true,
  });
  await c.put(
    `${base()}/services/${valetId}/custom-fields`,
    { fields: [{ key: "plate", label: "Plate", type: "text", required: true }] },
    admin,
  );
  coffeeId = await post(`${base()}/services/${serviceId}/items`, {
    name: "Coffee",
    priceCredits: 2,
    dailyStock: 3,
  });
  sandwichId = await post(`${base()}/services/${serviceId}/items`, {
    name: "Sandwich",
    priceCredits: 5,
  });

  acme = await post(`${base()}/client-accounts`, { name: "Acme", kind: "company" });
  globex = await post(`${base()}/client-accounts`, { name: "Globex", kind: "company" });
  await c.put(`${base()}/client-accounts/${acme}/buildings`, { buildingIds: [buildingId] }, admin);
  ana = await newMember("ana@example.com", acme);
  ben = await newMember("ben@example.com", acme);
  cy = await newMember("cy@example.com", globex);
  await c.put(`${base()}/client-accounts/${acme}/owner`, { personId: ben.personId }, admin);
  await c.post(
    `${base()}/client-accounts/${acme}/wallet/adjustments`,
    { amount: 100, note: "Test credits" },
    admin,
  );
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("starts with Requested, Accepted and Delivered, and lets managers rename them", async () => {
  const states = (await c.get(`${base()}/services/${serviceId}/request-states`, admin)).json() as {
    name: string;
  }[];
  expect(states.map((s) => s.name)).toEqual(["Requested", "Accepted", "Delivered"]);
  const bad = await c.put(
    `${base()}/services/${serviceId}/request-states`,
    { names: ["Only"] },
    admin,
  );
  expect(bad.statusCode).toBe(400);
  const dup = await c.put(
    `${base()}/services/${serviceId}/request-states`,
    { names: ["A", "a"] },
    admin,
  );
  expect(dup.statusCode).toBe(400);
  const renamed = await c.put(
    `${base()}/services/${serviceId}/request-states`,
    { names: ["Ordered", "Preparing", "Ready", "Served"] },
    admin,
  );
  expect(renamed.statusCode).toBe(200);
  expect((renamed.json() as unknown[]).length).toBe(4);
  expect(
    (
      await c.put(
        `${base()}/services/${serviceId}/request-states`,
        { names: ["A", "B"] },
        chef.accessToken,
      )
    ).statusCode,
  ).toBe(403);
});

it("sets the Fulfillment Team from the organization's staff only", async () => {
  const refused = await c.put(
    `${base()}/services/${serviceId}/team`,
    { personIds: [chef.personId, ana.personId] },
    admin,
  );
  expect(refused.statusCode).toBe(400);
  const set = await c.put(
    `${base()}/services/${serviceId}/team`,
    { personIds: [chef.personId] },
    admin,
  );
  expect(set.statusCode).toBe(200);
  expect((set.json() as { personId: string }[]).map((m) => m.personId)).toEqual([chef.personId]);
});

it("takes the stock and the credits when someone orders", async () => {
  const res = await order(
    ana.accessToken,
    [...coffees(2), { catalogItemId: sandwichId, quantity: 1 }],
    {
      note: "No sugar",
    },
  );
  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({
    state: "Ordered",
    status: "open",
    creditsCost: 9,
    note: "No sugar",
    requesterName: "ana",
  });
  expect(await stock()).toBe(1);
  expect(await balance()).toBe(91);
});

it("validates who orders, what and from where", async () => {
  expect((await order(cy.accessToken, coffees())).statusCode).toBe(403); // not a member of Acme
  expect(
    (await order(ana.accessToken, [{ catalogItemId: coffeeId, quantity: 0 }])).statusCode,
  ).toBe(400);
  expect(
    (await order(ana.accessToken, [{ catalogItemId: crypto.randomUUID(), quantity: 1 }]))
      .statusCode,
  ).toBe(400);
  expect((await order(ana.accessToken, [coffees()[0]!, coffees()[0]!])).statusCode).toBe(400); // duplicated line
  expect((await order(ana.accessToken, [], {}, valetId)).statusCode).toBe(400); // plate is required
  const valet = await order(ana.accessToken, [], { fields: { plate: "1234-ABC" } }, valetId);
  expect(valet.statusCode).toBe(201);
  expect(valet.json()).toMatchObject({ creditsCost: 0, fields: { plate: "1234-ABC" } });
  expect(await stock()).toBe(1);
});

it("rolls everything back when the wallet cannot pay", async () => {
  await c.post(
    `${base()}/client-accounts/${acme}/wallet/adjustments`,
    { amount: -88, note: "x" },
    admin,
  );
  expect(await balance()).toBe(3);
  const res = await order(
    ana.accessToken,
    coffees(1).concat([{ catalogItemId: sandwichId, quantity: 1 }]),
  );
  expect(res.statusCode).toBe(402);
  expect(await stock()).toBe(1); // the coffee taken before the charge failed came back
  expect(await balance()).toBe(3);
  await c.post(
    `${base()}/client-accounts/${acme}/wallet/adjustments`,
    { amount: 97, note: "x" },
    admin,
  );
});

it("lets only as many simultaneous orders succeed as there is stock", async () => {
  await handle.db.orm.public.CatalogItems.where({ id: coffeeId }).updateAndCount({
    stockRemaining: 2,
  });
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => order(ana.accessToken, coffees())));
  expect(results.filter((r) => r.statusCode === 201)).toHaveLength(2);
  expect(results.filter((r) => r.statusCode === 409)).toHaveLength(3);
  expect(await stock()).toBe(0);
});

it("cancels an untouched request: credits and stock come back, once", async () => {
  const before = { credits: await balance(), stock: await stock() };
  const created = await order(ana.accessToken, [{ catalogItemId: sandwichId, quantity: 2 }]);
  const id = (created.json() as { id: string }).id;
  expect(await balance()).toBe(before.credits - 10);
  expect((await c.post(`${base()}/requests/${id}/cancel`, {}, cy.accessToken)).statusCode).toBe(
    403,
  );
  const cancelled = await c.post(`${base()}/requests/${id}/cancel`, {}, ana.accessToken);
  expect(cancelled.json()).toMatchObject({ status: "cancelled", creditsRefunded: 10 });
  expect(await balance()).toBe(before.credits);
  expect((await c.post(`${base()}/requests/${id}/cancel`, {}, ana.accessToken)).statusCode).toBe(
    409,
  );
  expect(await balance()).toBe(before.credits);

  // A coffee returns to the stock, never above the daily amount.
  await handle.db.orm.public.CatalogItems.where({ id: coffeeId }).updateAndCount({
    stockRemaining: 2,
  });
  const coffee = await order(ana.accessToken, coffees(1));
  expect(await stock()).toBe(1);
  await c.post(
    `${base()}/requests/${(coffee.json() as { id: string }).id}/cancel`,
    {},
    ben.accessToken,
  );
  expect(await stock()).toBe(2);
});

it("moves a request through the states, by the team or a manager only", async () => {
  const id = (
    (await order(ana.accessToken, [{ catalogItemId: sandwichId, quantity: 1 }])).json() as {
      id: string;
    }
  ).id;
  expect((await advance(id, ana.accessToken)).statusCode).toBe(403);
  expect((await advance(id, bartender.accessToken)).statusCode).toBe(403); // fulfils, but not this team
  expect((await advance(id, chef.accessToken)).json()).toMatchObject({
    state: "Preparing",
    status: "open",
  });
  expect((await c.post(`${base()}/requests/${id}/cancel`, {}, ana.accessToken)).statusCode).toBe(
    409,
  ); // already being prepared
  expect((await advance(id, admin)).json()).toMatchObject({ state: "Ready", status: "open" });
  const done = await advance(id, chef.accessToken);
  expect(done.json()).toMatchObject({ state: "Served", status: "delivered" });
  expect((await advance(id, chef.accessToken)).statusCode).toBe(409);
});

it("lets only one of two simultaneous advances win", async () => {
  const id = (
    (await order(ana.accessToken, [{ catalogItemId: sandwichId, quantity: 1 }])).json() as {
      id: string;
    }
  ).id;
  const results = await Promise.all([advance(id, chef.accessToken), advance(id, admin)]);
  expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([200, 409]);
});

it("shows the Fulfillment Team its queue, oldest first, with the open requests only", async () => {
  const queue = (await c.get(`${base()}/services/${serviceId}/queue`, chef.accessToken)).json() as {
    status: string;
    createdAt: string;
  }[];
  expect(queue.length).toBeGreaterThan(0);
  expect(queue.every((r) => r.status === "open")).toBe(true);
  const times = queue.map((r) => r.createdAt);
  expect([...times].sort((a, b) => a.localeCompare(b))).toEqual(times);
  expect(
    (await c.get(`${base()}/services/${serviceId}/queue`, bartender.accessToken)).statusCode,
  ).toBe(403);
  expect((await c.get(`${base()}/services/${serviceId}/queue`, ana.accessToken)).statusCode).toBe(
    403,
  );
  expect(
    (await c.get(`${base()}/services/${serviceId}/queue/stream`, ana.accessToken)).statusCode,
  ).toBe(403);
});

it("ends the live queue when the access token expires", async () => {
  const token = await t.issuer.token({ email: "chef@example.com", expiresIn: 2 });
  // The response is read to its end, so this only returns because the server closed it.
  const res = await c.get(`${base()}/services/${serviceId}/queue/stream`, token);
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toBe("text/event-stream");
});

it("announces every change to whoever listens", async () => {
  const events = t.app.get(RequestEvents);
  const next = firstValueFrom(events.all());
  const res = await order(ben.accessToken, [{ catalogItemId: sandwichId, quantity: 1 }]);
  const request = res.json() as { id: string };
  expect(await next).toMatchObject({
    type: "created",
    organizationId: orgA.id,
    serviceId,
    requestId: request.id,
    personId: ben.personId,
    state: "Ordered",
    status: "open",
  });
  const moved = firstValueFrom(events.all());
  await advance(request.id, chef.accessToken);
  expect(await moved).toMatchObject({ type: "advanced", state: "Preparing" });
});

it("keeps requests visible to their owner, the account owner and staff", async () => {
  const id = (
    (await order(ana.accessToken, [{ catalogItemId: sandwichId, quantity: 1 }])).json() as {
      id: string;
    }
  ).id;
  expect((await c.get(`${base()}/requests/${id}`, ana.accessToken)).statusCode).toBe(200);
  expect((await c.get(`${base()}/requests/${id}`, ben.accessToken)).statusCode).toBe(200);
  expect((await c.get(`${base()}/requests/${id}`, admin)).statusCode).toBe(200);
  expect((await c.get(`${base()}/requests/${id}`, cy.accessToken)).statusCode).toBe(404);
  expect((await c.get(`/organizations/${orgB.id}/requests/${id}`, adminB)).statusCode).toBe(404);
  const mine = (await c.get("/me/requests", ana.accessToken)).json() as { personId: string }[];
  expect(mine.length).toBeGreaterThan(3);
  expect(mine.every((r) => r.personId === ana.personId)).toBe(true);
  expect((await c.get(`${base()}/requests`, ana.accessToken)).statusCode).toBe(403);
  const open = (
    await c.get(`${base()}/requests?status=open&serviceId=${serviceId}`, admin)
  ).json() as {
    status: string;
  }[];
  expect(open.every((r) => r.status === "open")).toBe(true);
});

it("will not remove a state that requests still use", async () => {
  const res = await c.put(
    `${base()}/services/${serviceId}/request-states`,
    { names: ["A", "B"] },
    admin,
  );
  expect(res.statusCode).toBe(409);
});

it("audits the lifecycle", async () => {
  const actions = (await handle.db.orm.public.AuditRecords.all()).map((r) => r.action);
  for (const action of [
    "request.created",
    "request.advanced",
    "request.cancelled",
    "request_states.set",
    "fulfillment_team.set",
  ])
    expect(actions).toContain(action);
});

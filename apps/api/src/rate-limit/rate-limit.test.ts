import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { rateLimitBuckets } from "../db/schema/index.ts";
import { RateLimiter } from "./rate-limiter.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let limiter: RateLimiter;
let org: TestOrganization;
let admin: string;
let buildingId: string;

const ask = (email: string) => c.post("/access-requests", { buildingId, name: "Visitor", email });

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  limiter = t.app.get(RateLimiter);
  org = await c.newOrganization("alpha");
  admin = (await c.onboard(org, "admin@example.com")).cookie;
  buildingId = (
    (
      await c.post(
        `/organizations/${org.id}/buildings`,
        { name: "Torre", type: "office", timeZone: "UTC" },
        admin,
      )
    ).json() as {
      id: string;
    }
  ).id;
}, 180_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("counts hits per key in a fixed window and resets in the next one", async () => {
  const at = new Date("2030-01-01T10:00:10Z");
  const verdicts = [];
  for (let i = 0; i < 4; i++) verdicts.push(await limiter.hit("k", 3, 60, at));
  expect(verdicts.map((v) => v.allowed)).toEqual([true, true, true, false]);
  expect(verdicts[3]!.retryAfter).toBe(50);
  expect((await limiter.hit("other", 3, 60, at)).allowed).toBe(true);
  expect((await limiter.hit("k", 3, 60, new Date("2030-01-01T10:01:00Z"))).allowed).toBe(true);
});

it("counts correctly when many requests arrive at once", async () => {
  const at = new Date("2030-02-01T10:00:00Z");
  const verdicts = await Promise.all(
    Array.from({ length: 20 }, () => limiter.hit("burst", 5, 60, at)),
  );
  expect(verdicts.filter((v) => v.allowed)).toHaveLength(5);
});

it("answers 429 with Retry-After once an email is asked for too often", async () => {
  for (let i = 0; i < 3; i++) expect((await ask("same@example.com")).statusCode).toBe(202);
  const blocked = await ask("Same@Example.com"); // case does not dodge the limit
  expect(blocked.statusCode).toBe(429);
  expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  expect((await ask("different@example.com")).statusCode).toBe(202);
});

it("limits the client address across emails", async () => {
  // 5 requests count so far (a refused one counts too); the hourly limit is 10 per address.
  for (let i = 0; i < 5; i++) expect((await ask(`user${i}@example.com`)).statusCode).toBe(202);
  expect((await ask("one-more@example.com")).statusCode).toBe(429);
});

it("limits the public invitation endpoint and spares routes without a rule", async () => {
  let last = 0;
  for (let i = 0; i < 21; i++)
    last = (
      await c.post("/invitations/accept", {
        token: "nope",
        name: "X",
        password: "a long enough password",
      })
    ).statusCode;
  expect(last).toBe(429);
  expect((await c.get("/health")).statusCode).toBe(200);
});

it("purges windows that are over", async () => {
  expect(await limiter.purge(new Date("2031-01-01T00:00:00Z"))).toBeGreaterThan(0);
  expect(await handle.db.select().from(rateLimitBuckets)).toEqual(
    expect.not.arrayContaining([expect.objectContaining({ key: "k" })]),
  );
});

import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import type { TokenOptions } from "../../test/issuer.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let org: TestOrganization;

const EMAIL = "ana@example.com";
const me = async (options: Partial<TokenOptions> = {}) =>
  c.get("/me", await t.issuer.token({ email: EMAIL, ...options }));

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  org = await c.newOrganization("alpha");
  await c.onboard(org, EMAIL);
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("serves protected routes to the Person behind a valid access token", async () => {
  const res = await me();
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ email: EMAIL });
});

it("rejects a request without a usable token", async () => {
  expect((await c.get("/me")).statusCode).toBe(401);
  expect((await c.get("/me", "not-a-token")).statusCode).toBe(401);
  const basic = await t.app.inject({
    method: "GET",
    url: "/me",
    headers: { authorization: "Basic YTpi" },
  });
  expect(basic.statusCode).toBe(401);
});

it("rejects a token that is forged, expired, from another realm or for another API", async () => {
  expect((await me({ forged: true })).statusCode).toBe(401);
  expect((await me({ expiresIn: -60 })).statusCode).toBe(401);
  expect((await me({ issuer: "http://localhost/realms/other" })).statusCode).toBe(401);
  expect((await me({ audience: "other-api" })).statusCode).toBe(401);
});

it("gives nothing to an account that belongs to no Person, and never creates one", async () => {
  expect((await me({ email: "stranger@example.com" })).statusCode).toBe(403);
  expect(
    (
      await handle.db.orm.public.People.where({ email: "stranger@example.com" }).aggregate(
        (agg) => ({ total: agg.count() }),
      )
    ).total,
  ).toBe(0);
});

it("recognises a Person by the account, not by the email", async () => {
  // Another account that claims the same email is a stranger...
  expect((await me({ subject: "someone-else" })).statusCode).toBe(403);
  // ...and the same account with a new email is still the same Person.
  const renamed = await me({ email: "new@example.com", subject: t.issuer.subjectOf(EMAIL) });
  expect(renamed.json()).toMatchObject({ email: EMAIL });
});

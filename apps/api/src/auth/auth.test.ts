import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../test/support.js";
import { createDb } from "../db/client.js";
import { accounts, people } from "../db/schema/index.js";

let t: TestApp;
let handle: ReturnType<typeof createDb>;

const PASSWORD = "correct horse battery staple";

async function addPerson(email: string, verified: boolean) {
  const [person] = await handle.db
    .insert(people)
    .values({ name: "Ana", email, emailVerified: verified })
    .returning();
  await handle.db.insert(accounts).values({
    accountId: person!.id,
    providerId: "credential",
    userId: person!.id,
    password: await hashPassword(PASSWORD),
  });
  return person!;
}

const jsonHeaders = {
  "content-type": "application/json",
  origin: "http://localhost:3001",
};
const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  t.app.inject({
    method: "POST",
    url,
    payload: JSON.stringify(payload),
    headers: { ...jsonHeaders, ...headers },
  });

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  await addPerson("verified@example.com", true);
  await addPerson("pending@example.com", false);
}, 120_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("has no open sign-up", async () => {
  const res = await post("/api/auth/sign-up/email", {
    name: "Eve",
    email: "eve@example.com",
    password: PASSWORD,
  });
  expect(res.statusCode).toBeGreaterThanOrEqual(400);
  const rows = await handle.db.select().from(people).where(eq(people.email, "eve@example.com"));
  expect(rows).toHaveLength(0);
});

it("signs in a verified Person and serves protected routes with the session", async () => {
  const signIn = await post("/api/auth/sign-in/email", {
    email: "verified@example.com",
    password: PASSWORD,
  });
  expect(signIn.statusCode).toBe(200);
  const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  expect(cookie).toContain("session_token");

  const me = await t.app.inject({ method: "GET", url: "/me", headers: { cookie } });
  expect(me.statusCode).toBe(200);
  expect(me.json()).toMatchObject({ email: "verified@example.com" });
});

it("rejects protected routes without a session", async () => {
  const res = await t.app.inject({ method: "GET", url: "/me" });
  expect(res.statusCode).toBe(401);
});

it("rejects a wrong password", async () => {
  const res = await post("/api/auth/sign-in/email", {
    email: "verified@example.com",
    password: "nope-nope-nope",
  });
  expect(res.statusCode).toBe(401);
});

it("blocks an unverified Person and sends a verification email", async () => {
  const res = await post("/api/auth/sign-in/email", {
    email: "pending@example.com",
    password: PASSWORD,
  });
  expect(res.statusCode).toBe(403);
  await expect
    .poll(() => t.mails.some((m) => m.to === "pending@example.com" && m.subject.includes("Verify")))
    .toBe(true);
});

it("sends a magic link only to existing Persons and never creates one", async () => {
  await post("/api/auth/sign-in/magic-link", { email: "stranger@example.com" });
  await post("/api/auth/sign-in/magic-link", { email: "verified@example.com" });
  expect(
    t.mails.some((m) => m.to === "verified@example.com" && m.subject.includes("sign-in link")),
  ).toBe(true);
  const rows = await handle.db
    .select()
    .from(people)
    .where(eq(people.email, "stranger@example.com"));
  expect(rows).toHaveLength(0);
});

import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";

let t: TestApp;
let c: ReturnType<typeof createClient>;
let org: TestOrganization;
let admin: string;

const session = (id: string) => ({ id, start: Date.now() - 60_000, lastAccess: Date.now() });

beforeAll(async () => {
  t = await startTestApp();
  c = createClient(t);
  org = await c.newOrganization("alpha");
  admin = (await c.onboard(org, "admin@example.com")).accessToken;
}, 120_000);

afterAll(async () => {
  await t?.stop();
});

it("shows how the Person signs in, without any secret", async () => {
  const subject = t.issuer.subjectOf("admin@example.com");
  t.issuer.credentials.set(subject, [
    { id: "p", type: "password", createdDate: 0, secretData: "secret" },
    { id: "k", type: "webauthn-passwordless", userLabel: "Phone", createdDate: 1_800_000_000_000 },
  ]);
  t.issuer.sessions.set(subject, [session("other"), session("mine")]);
  const token = await t.issuer.token({ email: "admin@example.com", sessionId: "mine" });
  const response = await c.get("/me/security", token);
  expect(response.statusCode).toBe(200);
  expect(response.body).not.toContain("secret");
  expect(response.json()).toMatchObject({
    password: { id: "p" },
    passkeys: [{ id: "k", name: "Phone" }],
    secondFactors: [],
    sessions: [
      { id: "mine", current: true },
      { id: "other", current: false },
    ],
  });
});

it("ends only the Person's own other sessions", async () => {
  const subject = t.issuer.subjectOf("admin@example.com");
  t.issuer.sessions.set(subject, [session("mine"), session("laptop"), session("phone")]);
  t.issuer.sessions.set("somebody-else", [session("theirs")]);
  const token = await t.issuer.token({ email: "admin@example.com", sessionId: "mine" });
  expect((await c.del("/me/security/sessions/theirs", token)).statusCode).toBe(404);
  expect((await c.del("/me/security/sessions/mine", token)).statusCode).toBe(400);
  expect((await c.del("/me/security/sessions/laptop", token)).statusCode).toBe(204);
  expect((await c.post("/me/security/sessions/end-others", {}, token)).statusCode).toBe(204);
  expect(t.issuer.sessions.get(subject)?.map((s) => s.id)).toEqual(["mine"]);
  expect(t.issuer.sessions.get("somebody-else")).toHaveLength(1);
});

it("lets the Person correct their name", async () => {
  expect((await c.put("/me/name", { name: "  " }, admin)).statusCode).toBe(400);
  expect((await c.put("/me/name", { name: "Ada" }, admin)).statusCode).toBe(200);
  expect((await c.get("/me", admin)).json()).toMatchObject({ name: "Ada" });
});

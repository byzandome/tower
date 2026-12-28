import { afterAll, beforeAll, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../test/support.ts";

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(() => t?.stop());

it("reports ok without a session", async () => {
  const res = await t.app.inject({ method: "GET", url: "/health" });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: "ok" });
});

it("answers 500 on the error tracking check", async () => {
  const res = await t.app.inject({ method: "GET", url: "/debug/error" });
  expect(res.statusCode).toBe(500);
});

import "reflect-metadata";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(() => app.close());

it("reports ok", async () => {
  const res = await app.inject({ method: "GET", url: "/health" });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: "ok" });
});

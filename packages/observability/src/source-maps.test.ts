import { expect, it } from "vitest";
import { compiledFile } from "./source-maps.ts";

it("names compiled files the same in the browser and the server", () => {
  expect(compiledFile("https://tower.example.com/web-static/_next/static/chunks/a.js")).toBe(
    "app:///dist/static/chunks/a.js",
  );
  expect(compiledFile("https://tower.example.com/admin/_next/static/chunks/a.js")).toBe(
    "app:///dist/static/chunks/a.js",
  );
  expect(compiledFile("/app/apps/web/.next/server/chunks/ssr/[root]__1._.js")).toBe(
    "app:///dist/server/chunks/ssr/[root]__1._.js",
  );
});

it("leaves the files of packages alone", () => {
  const file = "/app/node_modules/next/dist/server/base-server.js";
  expect(compiledFile(file)).toBe(file);
});

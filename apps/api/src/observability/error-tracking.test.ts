import { expect, it } from "vitest";
import { ingestDsn } from "./error-tracking.ts";

const dsn = "https://key@public.example.com/5";

it("keeps the DSN when no host is given", () => {
  expect(ingestDsn(dsn)).toBe(dsn);
});

it("swaps only the host of the DSN", () => {
  expect(ingestDsn(dsn, "internal.example.com")).toBe("https://key@internal.example.com/5");
});

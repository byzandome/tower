import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { logEntry, logInEntries } from "./log.ts";

const { warn, error } = console;
let written: string[];
beforeEach(() => {
  written = [];
  vi.spyOn(process.stderr, "write").mockImplementation((text) => {
    written.push(String(text));
    return true;
  });
  logInEntries();
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(console, { warn, error });
});

it("writes an error and its stack in one line", () => {
  const failure = new Error("The API answered 500");
  console.error("\u001b[31m⨯\u001b[39m", failure);
  expect(written).toHaveLength(1);
  expect(written[0]?.trimEnd()).not.toContain("\n");
  const { level, msg } = JSON.parse(written[0] ?? "") as { level: string; msg: string };
  expect(level).toBe("error");
  expect(msg).toMatch(/^⨯ /);
  expect(msg).toContain("The API answered 500");
  expect(msg).toContain("log.test.ts");
});

it("writes the same error once, unless it says something else", () => {
  const failure = new Error("x");
  console.error(failure);
  console.error(failure);
  console.error("closing", failure);
  console.error(new Error("x"));
  expect(written).toHaveLength(3);
});

it("keeps messages that repeat", () => {
  console.warn("slow");
  console.warn("slow");
  expect(written).toEqual(['{"level":"warn","msg":"slow"}\n', '{"level":"warn","msg":"slow"}\n']);
});

it("cuts what is too long for a line", () => {
  expect(logEntry("error", ["x".repeat(50_000)]).length).toBeLessThan(16_000);
});

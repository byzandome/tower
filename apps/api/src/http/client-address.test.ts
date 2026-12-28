import { createHmac } from "node:crypto";
import { expect, it } from "vitest";
import { clientAddress } from "./client-address.ts";

const secret = "a-secret-of-at-least-32-characters";
const sign = (address: string, key = secret) =>
  `${address};${createHmac("sha256", key).update(address).digest("base64url")}`;
const ask = (signed: string, clientAddressSecret: string | undefined = secret) =>
  clientAddress(
    new Headers({ "x-tower-client": signed, "x-forwarded-for": "10.0.0.2" }),
    "10.0.0.1",
    { trustProxy: true, clientAddressSecret },
  );

it("believes an address signed with the secret", () => {
  expect(ask(sign("203.0.113.7"))).toBe("203.0.113.7");
});

it.each([
  ["another secret", sign("203.0.113.7", "x".repeat(32))],
  ["another address", sign("203.0.113.7").replace("113.7", "113.8")],
  ["no signature", "203.0.113.7"],
])("ignores a header with %s", (_, signed) => {
  expect(ask(signed)).toBe("10.0.0.2");
});

it("ignores the header without a secret of its own", () => {
  expect(ask(sign("203.0.113.7"), "")).toBe("10.0.0.2");
});

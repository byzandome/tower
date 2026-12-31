import { expect, it } from "vitest";
import { scrub } from "./privacy.ts";

it("removes who caused the error and what travels in query strings", () => {
  const event = scrub({
    type: undefined,
    user: { ip_address: "203.0.113.7" },
    breadcrumbs: [{ message: "clicked" }],
    request: {
      url: "https://tower.example.com/invitations/accept?token=secret",
      headers: { "User-Agent": "Browser", Referer: "https://tower.example.com/?q=ana" },
      cookies: { tower_session: "secret" },
    },
    exception: { values: [{ value: "The API answered 500 to /people?search=ana" }] },
  });
  expect(event).toEqual({
    type: undefined,
    request: {
      url: "https://tower.example.com/invitations/accept",
      headers: { "User-Agent": "Browser" },
    },
    exception: { values: [{ value: "The API answered 500 to /people" }] },
  });
});

it("leaves a question in a message alone", () => {
  expect(scrub({ type: undefined, message: "Is it on? No" }).message).toBe("Is it on? No");
});

import { expect, it, vi } from "vitest";
import { createMailer, createResendMailer } from "./mailer.ts";

const message = { to: "ana@example.com", subject: "Hi", text: "Body", html: "<p>Body</p>" };

it("posts the email to Resend with the API key", async () => {
  const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
  await createResendMailer(
    "re_key",
    "Tower <no-reply@example.com>",
    fetchImpl as unknown as typeof fetch,
  ).send(message);
  const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://api.resend.com/emails");
  expect((init.headers as Record<string, string>).authorization).toBe("Bearer re_key");
  expect(JSON.parse(init.body as string)).toEqual({
    from: "Tower <no-reply@example.com>",
    to: ["ana@example.com"],
    subject: "Hi",
    text: "Body",
    html: "<p>Body</p>",
  });
});

it("fails loudly when Resend rejects the email", async () => {
  const fetchImpl = vi.fn(async () => new Response("{}", { status: 422 }));
  await expect(
    createResendMailer("k", "f", fetchImpl as unknown as typeof fetch).send(message),
  ).rejects.toThrow("422");
});

it("needs one transport configured", () => {
  expect(() => createMailer({ mailFrom: "f" })).toThrow("RESEND_API_KEY or SMTP_URL");
});

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, type MockInstance, vi } from "vitest";
import { createClient, PASSWORD, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { MAILER } from "../core/tokens.ts";
import { createDb } from "../db/client.ts";
import { messageDeliveries, messages, notifications } from "../db/schema/index.ts";
import { LOCALES, renderNotification, t as translate } from "../i18n/i18n.ts";
import type { Mailer } from "../mail/mailer.ts";
import { NotificationsService } from "../notifications/notifications.service.ts";
import { PUSH_PROVIDER, type PushProvider } from "../notifications/push-provider.ts";
import { RetentionService } from "../compliance/retention.service.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let org: TestOrganization;
let admin: string;
let acme: string;
let ana: { personId: string; cookie: string };
let send: MockInstance<PushProvider["send"]>;

const base = () => `/organizations/${org.id}`;
const invite = (email: string) =>
  c.post(`${base()}/client-accounts/${acme}/invitations`, { email }, admin);
const mailTo = (email: string) => [...t.mails].reverse().find((m) => m.to === email);

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  send = vi.spyOn(t.app.get<PushProvider>(PUSH_PROVIDER), "send");
  org = await c.newOrganization("alpha");
  admin = (await c.onboard(org, "admin@example.com")).cookie;
  acme = (
    (
      await c.post(`${base()}/client-accounts`, { name: "Acme", kind: "company" }, admin)
    ).json() as {
      id: string;
    }
  ).id;
  await invite("ana@example.com");
  const accepted = await c.post("/invitations/accept", {
    token: c.tokenFor("ana@example.com"),
    name: "Ana",
    password: PASSWORD,
  });
  ana = {
    personId: (accepted.json() as { personId: string }).personId,
    cookie: await c.signIn("ana@example.com"),
  };
}, 180_000);

afterAll(async () => {
  await handle?.pool.end();
  await t?.stop();
});

it("has every message in both languages", () => {
  const mails = [
    "auth.reset_password",
    "auth.verify_email",
    "auth.magic_link",
    "invitation.organization",
    "invitation.client_account",
  ];
  const notices = [
    "request.advanced",
    "request.delivered",
    "reservation.starting",
    "reservation.ending",
    "news.published",
  ];
  for (const locale of LOCALES) {
    for (const kind of mails)
      for (const part of ["subject", "body"])
        expect(translate(locale, `mail.${kind}.${part}`)).not.toBe(`mail.${kind}.${part}`);
    for (const kind of notices)
      for (const part of ["title", "body"])
        expect(translate(locale, `notification.${kind}.${part}`)).not.toBe(
          `notification.${kind}.${part}`,
        );
  }
  expect(
    renderNotification("es", "reservation.starting", { startsAt: "2030-01-01T10:00:00Z" }),
  ).toMatchObject({ title: "Tu reserva empieza pronto" });
});

it("writes an invitation in the organization's language and identifies it", async () => {
  expect((await c.put(`${base()}/locale`, { locale: "fr" }, admin)).statusCode).toBe(400);
  expect((await c.put(`${base()}/locale`, { locale: "es" }, ana.cookie)).statusCode).toBe(403);
  expect((await c.put(`${base()}/locale`, { locale: "es" }, admin)).json()).toEqual({
    id: org.id,
    defaultLocale: "es",
  });

  expect((await invite("newcomer@example.com")).statusCode).toBe(201);
  const mail = mailTo("newcomer@example.com")!;
  expect(mail.subject).toBe("Te han invitado a Acme en Tower");
  expect(mail.text).toContain("Únete a Acme");
  expect(mail.text).toContain("caduca en 7 días");
  const id = mail.headers?.["X-Tower-Message-Id"];
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(mail.headers?.["X-Tower-Kind"]).toBe("invitation.client_account");
  expect(mail.text).toContain(`Ref: ${id}`);

  const [row] = await handle.db.select().from(messages).where(eq(messages.id, id!));
  expect(row).toMatchObject({
    kind: "invitation.client_account",
    locale: "es",
    organizationId: org.id,
    personId: null,
    data: { invitationId: expect.any(String), organizationId: org.id },
  });
  // The log holds neither the address, nor the text, nor the link token.
  const stored = JSON.stringify(row);
  expect(stored).not.toContain("newcomer@example.com");
  expect(stored).not.toContain("Únete");
  expect(stored).not.toContain(c.tokenFor("newcomer@example.com"));
  const deliveries = await handle.db
    .select()
    .from(messageDeliveries)
    .where(eq(messageDeliveries.messageId, id!));
  expect(deliveries).toMatchObject([{ channel: "email", status: "sent" }]);
});

it("writes to a person in the language of their account, not the organization's", async () => {
  // Ana's account is in English while the organization defaults to Spanish.
  expect((await c.get("/me", ana.cookie)).json()).toMatchObject({ locale: "en" });
  await c.post("/api/auth/sign-in/magic-link", { email: "ana@example.com" });
  await vi.waitFor(() =>
    expect(mailTo("ana@example.com")?.subject).toBe("Your Tower sign-in link"),
  );
  expect(mailTo("ana@example.com")?.headers?.["X-Tower-Kind"]).toBe("auth.magic_link");

  expect((await c.put("/me/locale", { locale: "fr" }, ana.cookie)).statusCode).toBe(400);
  expect((await c.put("/me/locale", { locale: "es" }, ana.cookie)).json()).toEqual({
    locale: "es",
  });
  expect((await c.get("/me", ana.cookie)).json()).toMatchObject({ locale: "es" });
  await c.post("/api/auth/sign-in/magic-link", { email: "ana@example.com" });
  await vi.waitFor(() =>
    expect(mailTo("ana@example.com")?.subject).toBe("Tu enlace de acceso a Tower"),
  );
  // The magic link is a secret: it is in the text and never in the log.
  const sent = mailTo("ana@example.com")!;
  const [logged] = await handle.db
    .select()
    .from(messages)
    .where(eq(messages.id, sent.headers!["X-Tower-Message-Id"]!));
  expect(logged).toMatchObject({
    kind: "auth.magic_link",
    locale: "es",
    personId: ana.personId,
    data: {},
  });
});

it("keeps one id for the inbox item, the push and the log, each in its own language", async () => {
  // The account is in Spanish; the phone's app says English.
  await c.put(
    "/me/devices",
    { platform: "ios", token: "ana-phone-token", locale: "en" },
    ana.cookie,
  );
  send.mockClear();
  const notifications$ = t.app.get(NotificationsService);
  const { delivery, messageIds } = await notifications$.notify({
    organizationId: org.id,
    personIds: [ana.personId],
    kind: "request.advanced",
    data: { requestId: "11111111-1111-4111-8111-111111111111", state: "Preparing" },
  });
  await delivery;
  const [messageId] = messageIds;

  expect(send).toHaveBeenCalledTimes(1);
  const [device, payload] = send.mock.calls[0]!;
  expect(device.token).toBe("ana-phone-token");
  expect(payload).toMatchObject({
    title: "Your request has an update", // the phone's language
    data: { messageId, kind: "request.advanced", state: "Preparing" },
  });

  const inbox = (await c.get("/me/notifications", ana.cookie)).json() as {
    id: string;
    kind: string;
    data: Record<string, string>;
    title: string;
  }[];
  const item = inbox.find((n) => n.id === messageId)!;
  expect(item).toMatchObject({
    kind: "request.advanced",
    data: { state: "Preparing" },
    title: "Tu pedido tiene novedades", // the account's language
  });
  const deliveries = await handle.db
    .select()
    .from(messageDeliveries)
    .where(eq(messageDeliveries.messageId, messageId!));
  expect(
    deliveries.map((d) => `${d.channel}:${d.status}`).sort((a, b) => a.localeCompare(b)),
  ).toEqual(["email:skipped", "inbox:sent", "push:sent"]);
});

it("rewrites the inbox when the language changes, keeping kind and data", async () => {
  const read = async () =>
    (await c.get("/me/notifications?limit=1", ana.cookie)).json() as {
      title: string;
      kind: string;
      data: Record<string, string>;
    }[];
  const [spanish] = await read();
  await c.put("/me/locale", { locale: "en" }, ana.cookie);
  const [english] = await read();
  expect(spanish!.title).toBe("Tu pedido tiene novedades");
  expect(english!.title).toBe("Your request has an update");
  expect(english).toMatchObject({ kind: spanish!.kind, data: spanish!.data });
});

it("records a failed email without failing the notification", async () => {
  await c.put("/me/notification-preferences", { push: false, email: true }, ana.cookie);
  const mailer = t.app.get<Mailer>(MAILER);
  const failing = vi.spyOn(mailer, "send").mockRejectedValueOnce(new Error("smtp down"));
  const { delivery, messageIds } = await t.app.get(NotificationsService).notify({
    organizationId: org.id,
    personIds: [ana.personId],
    kind: "request.delivered",
    data: { requestId: "22222222-2222-4222-8222-222222222222", state: "Delivered" },
  });
  await delivery;
  failing.mockRestore();
  const deliveries = await handle.db
    .select()
    .from(messageDeliveries)
    .where(eq(messageDeliveries.messageId, messageIds[0]!));
  expect(deliveries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        channel: "email",
        status: "failed",
        error: expect.stringContaining("smtp down"),
      }),
      expect.objectContaining({ channel: "push", status: "skipped" }),
    ]),
  );
  // And with email working, the notification mail is localised and carries the id.
  const ok = await t.app.get(NotificationsService).notify({
    organizationId: org.id,
    personIds: [ana.personId],
    kind: "request.delivered",
    data: { requestId: "22222222-2222-4222-8222-222222222222", state: "Delivered" },
  });
  await ok.delivery;
  const mail = mailTo("ana@example.com")!;
  expect(mail.subject).toBe("Your request is done");
  expect(mail.headers?.["X-Tower-Message-Id"]).toBe(ok.messageIds[0]);
});

it("keeps messages for the period the retention policy says, and no longer", async () => {
  const [old] = await handle.db
    .insert(messages)
    .values({
      organizationId: org.id,
      personId: ana.personId,
      kind: "request.advanced",
      locale: "en",
      data: {},
      createdAt: new Date("2020-01-01T00:00:00Z"),
    })
    .returning();
  const retention = t.app.get(RetentionService);
  const dry = await retention.run(org.id, { kind: "system" }, { dryRun: true });
  expect(dry.messages).toBeGreaterThanOrEqual(1);
  expect(await handle.db.select().from(messages).where(eq(messages.id, old!.id))).toHaveLength(1);
  const done = await retention.run(org.id, { kind: "system" }, { dryRun: false });
  expect(done.messages).toBe(dry.messages);
  expect(await handle.db.select().from(messages).where(eq(messages.id, old!.id))).toHaveLength(0);
  // Recent messages and the inbox are untouched by it.
  expect((await handle.db.select().from(notifications)).length).toBeGreaterThan(0);
});

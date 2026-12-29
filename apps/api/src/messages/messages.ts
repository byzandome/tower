import { inject } from "@needle-di/core";
import { DB, ENV, MAILER, PUSH_PROVIDER } from "../di.ts";
import { randomUUID } from "node:crypto";
import type { Env } from "../config/env.ts";
import type { Database } from "../db/client.ts";
import type { MessageChannel } from "../db/enums.ts";
import { DEFAULT_LOCALE, isLocale, type Locale, renderNotification, t } from "../i18n/i18n.ts";
import type { Mailer } from "../mail/mailer.ts";
import { renderEmail } from "../mail/template.tsx";
import type { PushDevice, PushProvider } from "../notifications/push-provider.ts";

export interface NewMessage {
  organizationId: string | null;
  personId: string | null;
  kind: string;
  locale: Locale;
  /** The critical data to act on the message: ids and short values. Never tokens or addresses. */
  data: Record<string, string>;
}

export interface MessageRecord extends NewMessage {
  id: string;
}

type Delivery = { status: "sent" | "failed" | "skipped"; error?: string };

/** Sends and records every message Tower writes to a Person (ADR 0015). */
export class Messages {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly mailer: Mailer = inject(MAILER),
    private readonly push: PushProvider = inject(PUSH_PROVIDER),
    private readonly env: Env = inject(ENV),
  ) {}

  /** The language for a Person, or for an address that may belong to one, or for an Organization. */
  async localeFor(target: {
    personId?: string;
    email?: string;
    organizationId?: string | null;
  }): Promise<Locale> {
    const key = target.personId
      ? { id: target.personId }
      : target.email
        ? { email: target.email.trim().toLowerCase() }
        : undefined;
    if (key) {
      const person = await this.db.orm.public.People.whereUnique(key).select("locale").first();
      if (person && isLocale(person.locale)) return person.locale;
    }
    if (target.organizationId) {
      const organization = await this.db.orm.public.Organizations.whereUnique({
        id: target.organizationId,
      })
        .select("defaultLocale")
        .first();
      if (organization && isLocale(organization.defaultLocale)) return organization.defaultLocale;
    }
    return DEFAULT_LOCALE;
  }

  /** Writes the messages down and gives each its id. */
  async record(items: NewMessage[]): Promise<MessageRecord[]> {
    if (items.length === 0) return [];
    const rows = items.map((item) => ({ ...item, id: randomUUID() }));
    await this.db.orm.public.Messages.createAndCount(rows);
    return rows;
  }

  async delivered(messageId: string, channel: MessageChannel, delivery: Delivery) {
    await this.db.orm.public.MessageDeliveries.create({
      messageId,
      channel,
      status: delivery.status,
      error: delivery.error?.slice(0, 500) ?? null,
    });
  }

  /**
   * An email that must reach one address, such as an invitation. `params` fill the text
   * only (a link, a name) and are never stored. A failed send is recorded and thrown, because the
   * person is waiting for it.
   */
  async sendEmail(input: {
    kind: string;
    to: { personId: string } | { email: string };
    organizationId?: string | null;
    data?: Record<string, string>;
    params?: Record<string, string>;
  }) {
    const organizationId = input.organizationId ?? null;
    const email =
      "email" in input.to
        ? input.to.email
        : (
            await this.db.orm.public.People.whereUnique({ id: input.to.personId })
              .select("email")
              .first()
          )?.email;
    if (!email) throw new Error("The recipient has no address");
    const locale = await this.localeFor({ ...input.to, organizationId });
    const [message] = await this.record([
      {
        organizationId,
        personId: "personId" in input.to ? input.to.personId : await this.personIdOf(email),
        kind: input.kind,
        locale,
        data: input.data ?? {},
      },
    ]);
    await this.email(message!, email, { ...input.data, ...input.params }, true);
    return message!;
  }

  /**
   * Emails an already recorded message in its own language; records how it went. The words come
   * from the `mail.<kind>.*` strings, or from `text` for a notification, whose button opens Tower.
   */
  async email(
    message: MessageRecord,
    to: string,
    params: Record<string, string>,
    throwOnFailure = false,
    text?: { subject: string; body: string },
  ) {
    const say = (part: string) => t(message.locale, `mail.${message.kind}.${part}`, params);
    const content = text
      ? {
          title: text.subject,
          body: text.body,
          action: { label: t(message.locale, "mail.action.open"), url: this.env.appUrl },
        }
      : {
          title: say("title"),
          body: say("body"),
          action: { label: say("action"), url: params.link! },
          note: say("note"),
        };
    try {
      await this.mailer.send({
        to,
        subject: text?.subject ?? say("subject"),
        ...(await renderEmail({ ...content, locale: message.locale, messageId: message.id })),
        headers: { "X-Tower-Message-Id": message.id, "X-Tower-Kind": message.kind },
      });
      await this.delivered(message.id, "email", { status: "sent" });
    } catch (error) {
      await this.delivered(message.id, "email", { status: "failed", error: String(error) });
      if (throwOnFailure) throw error;
    }
  }

  /** Pushes one message to a Person's devices, each in the language its app is showing. */
  async pushTo(message: MessageRecord, devices: (PushDevice & { locale: string })[]) {
    if (devices.length === 0) return this.delivered(message.id, "push", { status: "skipped" });
    let sent = 0;
    const dead: string[] = [];
    let error: string | undefined;
    await Promise.all(
      devices.map(async (device) => {
        const locale = isLocale(device.locale) ? device.locale : message.locale;
        const { title, body } = renderNotification(locale, message.kind, message.data);
        try {
          const result = await this.push.send(device, {
            title,
            body,
            data: { ...message.data, messageId: message.id, kind: message.kind },
          });
          if (result === "invalid") dead.push(device.token);
          else sent++;
        } catch (cause) {
          error = String(cause);
        }
      }),
    );
    await this.delivered(message.id, "push", {
      status: sent > 0 ? "sent" : "failed",
      error: sent > 0 ? undefined : (error ?? "token no longer valid"),
    });
    return { dead };
  }

  private async personIdOf(email: string) {
    const person = await this.db.orm.public.People.where({ email: email.trim().toLowerCase() })
      .select("id")
      .first();
    return person?.id ?? null;
  }
}

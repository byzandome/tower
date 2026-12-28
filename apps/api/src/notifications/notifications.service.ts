import { type Database, type Models, mustExist } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { NotFoundException } from "../http/errors.ts";
import { Logger } from "../http/logger.ts";
import type { PushPlatform } from "../db/enums.ts";
import type { Scalars } from "@prisma/orm-postgres/components/runtime";
import { DEFAULT_LOCALE, isLocale, type Locale, renderNotification } from "../i18n/i18n.ts";
import { type MessageRecord, Messages } from "../messages/messages.ts";

export interface NotifyInput {
  organizationId: string;
  personIds: string[];
  /** What happened, as a stable code: `request.advanced`. The text comes from the catalog. */
  kind: string;
  /** The critical data to act on it: ids and short values, as strings. */
  data?: Record<string, string>;
}

export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly db: Database = inject(DB),
    private readonly messages: Messages = inject(Messages),
  ) {}

  /**
   * Records one message per person, puts it in their inbox, then pushes and emails those who want
   * it, each in their own language. The inbox is written before this returns; `delivery` resolves
   * when the push and email attempts are over, and callers on a request path need not wait for it.
   * A failing channel never fails the caller.
   */
  async notify(input: NotifyInput) {
    const personIds = [...new Set(input.personIds)];
    if (personIds.length === 0) return { delivery: Promise.resolve(), messageIds: [] };
    const recipients = await this.db.orm.public.People.where((r) => r.id.in(personIds))
      .select("id", "email", "locale")
      .all();
    const data = input.data ?? {};
    const records = await this.messages.record(
      recipients.map((r) => ({
        organizationId: input.organizationId,
        personId: r.id,
        kind: input.kind,
        locale: isLocale(r.locale) ? r.locale : DEFAULT_LOCALE,
        data,
      })),
    );
    if (records.length === 0) return { delivery: Promise.resolve(), messageIds: [] };
    // The inbox item shares the id of its message, so the push and the email point at it.
    await this.db.orm.public.Notifications.createAndCount(
      records.map((m) => ({
        id: m.id,
        organizationId: input.organizationId,
        personId: m.personId!,
        kind: m.kind,
        data: m.data,
      })),
    );
    await this.db.orm.public.MessageDeliveries.createAndCount(
      records.map((m) => ({
        messageId: m.id,
        channel: "inbox" as const,
        status: "sent" as const,
      })),
    );
    const delivery = this.deliver(records, recipients).catch((error: unknown) =>
      this.logger.error(`delivery failed: ${String(error)}`, error),
    );
    return { delivery, messageIds: records.map((m) => m.id) };
  }

  private async deliver(
    records: MessageRecord[],
    recipients: { id: string; email: string; locale: string }[],
  ) {
    const personIds = records.map((m) => m.personId!);
    const prefs = await this.db.orm.public.NotificationPreferences.where((r) =>
      r.personId.in(personIds),
    ).all();
    const devices = await this.db.orm.public.PushDevices.where((r) =>
      r.personId.in(personIds),
    ).all();
    const dead: string[] = [];
    await Promise.all(
      records.map(async (message) => {
        const pref = prefs.find((p) => p.personId === message.personId);
        const recipient = recipients.find((r) => r.id === message.personId)!;
        if (pref?.push ?? true) {
          const result = await this.messages.pushTo(
            message,
            devices.filter((d) => d.personId === message.personId),
          );
          if (result) dead.push(...result.dead);
        } else {
          await this.messages.delivered(message.id, "push", { status: "skipped" });
        }
        if (pref?.email ?? false) {
          const { title, body } = renderNotification(message.locale, message.kind, message.data);
          await this.messages.email(message, recipient.email, {}, false, { subject: title, body });
        } else {
          await this.messages.delivered(message.id, "email", { status: "skipped" });
        }
      }),
    );
    if (dead.length > 0)
      await this.db.orm.public.PushDevices.where((r) => r.token.in(dead)).deleteAndCount();
  }

  // ---- Inbox ---------------------------------------------------------------------------

  /** The inbox, with each item's text written in the reader's language as it is today. */
  async inbox(personId: string, options: { unreadOnly: boolean; limit: number; before?: Date }) {
    const rows = await this.db.orm.public.Notifications.where({ personId })
      .with((q) => options.unreadOnly && q.where({ readAt: null }))
      .with((q) => options.before && q.where((r) => r.createdAt.lt(options.before!)))
      .orderBy([(r) => r.createdAt.desc(), (r) => r.id.desc()])
      .limit(options.limit)
      .all();
    const locale = await this.messages.localeFor({ personId });
    return rows.map((row) => this.present(row, locale));
  }

  private present(row: Scalars<Models.public_Notifications>, locale: Locale) {
    return {
      ...row,
      ...renderNotification(locale, row.kind, row.data as Record<string, string>),
    };
  }

  async unreadCount(personId: string) {
    const unread = (
      await this.db.orm.public.Notifications.where({ personId, readAt: null }).aggregate((agg) => ({
        total: agg.count(),
      }))
    ).total;
    return { unread };
  }

  async markRead(personId: string, id: string, now = new Date()) {
    const current = await this.db.orm.public.Notifications.where({ id, personId }).first();
    if (!current) throw new NotFoundException("Notification not found");
    const row = current.readAt
      ? current
      : mustExist(
          await this.db.orm.public.Notifications.where({ id }).updateFirst({ readAt: now }),
        );
    return this.present(row, await this.messages.localeFor({ personId }));
  }

  async markAllRead(personId: string, now = new Date()) {
    const marked = await this.db.orm.public.Notifications.where({
      personId,
      readAt: null,
    }).updateAndCount({ readAt: now });
    return { marked };
  }

  // ---- Devices and preferences ------------------------------------------------------------

  /** A token belongs to one Person: registering it again moves it to whoever signed in last. */
  async registerDevice(personId: string, platform: PushPlatform, token: string, locale?: Locale) {
    const language = locale ?? (await this.messages.localeFor({ personId }));
    await this.db.orm.public.PushDevices.upsert({
      create: { personId, platform, token, locale: language },
      update: { personId, platform, locale: language },
      conflictOn: ["token"],
    });
    return { platform, token, locale: language };
  }

  async removeDevice(personId: string, token: string) {
    await this.db.orm.public.PushDevices.where({ personId, token }).deleteAndCount();
  }

  async preferences(personId: string) {
    const row = await this.db.orm.public.NotificationPreferences.whereUnique({ personId }).first();
    return { push: row?.push ?? true, email: row?.email ?? false };
  }

  async setPreferences(personId: string, input: { push: boolean; email: boolean }) {
    await this.db.orm.public.NotificationPreferences.upsert({
      create: { personId, ...input },
      update: { ...input, updatedAt: new Date() },
      conflictOn: ["personId"],
    });
    return input;
  }
}

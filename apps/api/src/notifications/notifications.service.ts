import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  messageDeliveries,
  notificationPreferences,
  notifications,
  people,
  type PushPlatform,
  pushDevices,
} from "../db/schema/index.ts";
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

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly messages: Messages,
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
    const recipients = await this.db
      .select({ id: people.id, email: people.email, locale: people.locale })
      .from(people)
      .where(inArray(people.id, personIds));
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
    await this.db.insert(notifications).values(
      records.map((m) => ({
        id: m.id,
        organizationId: input.organizationId,
        personId: m.personId!,
        kind: m.kind,
        data: m.data,
      })),
    );
    await this.db.insert(messageDeliveries).values(
      records.map((m) => ({
        messageId: m.id,
        channel: "inbox" as const,
        status: "sent" as const,
      })),
    );
    const delivery = this.deliver(records, recipients).catch((error: unknown) =>
      this.logger.error(`delivery failed: ${String(error)}`),
    );
    return { delivery, messageIds: records.map((m) => m.id) };
  }

  private async deliver(
    records: MessageRecord[],
    recipients: { id: string; email: string; locale: string }[],
  ) {
    const personIds = records.map((m) => m.personId!);
    const prefs = await this.db
      .select()
      .from(notificationPreferences)
      .where(inArray(notificationPreferences.personId, personIds));
    const devices = await this.db
      .select()
      .from(pushDevices)
      .where(inArray(pushDevices.personId, personIds));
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
    if (dead.length > 0) await this.db.delete(pushDevices).where(inArray(pushDevices.token, dead));
  }

  // ---- Inbox ---------------------------------------------------------------------------

  /** The inbox, with each item's text written in the reader's language as it is today. */
  async inbox(personId: string, options: { unreadOnly: boolean; limit: number; before?: Date }) {
    const rows = await this.db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.personId, personId),
          options.unreadOnly ? isNull(notifications.readAt) : undefined,
          options.before ? lt(notifications.createdAt, options.before) : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(options.limit);
    const locale = await this.messages.localeFor({ personId });
    return rows.map((row) => this.present(row, locale));
  }

  private present(row: typeof notifications.$inferSelect, locale: Locale) {
    return { ...row, ...renderNotification(locale, row.kind, row.data) };
  }

  async unreadCount(personId: string) {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.personId, personId), isNull(notifications.readAt)));
    return { unread: row!.count };
  }

  async markRead(personId: string, id: string, now = new Date()) {
    const [row] = await this.db
      .update(notifications)
      .set({ readAt: sql`coalesce(${notifications.readAt}, ${now})` })
      .where(and(eq(notifications.id, id), eq(notifications.personId, personId)))
      .returning();
    if (!row) throw new NotFoundException("Notification not found");
    return this.present(row, await this.messages.localeFor({ personId }));
  }

  async markAllRead(personId: string, now = new Date()) {
    const rows = await this.db
      .update(notifications)
      .set({ readAt: now })
      .where(and(eq(notifications.personId, personId), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    return { marked: rows.length };
  }

  // ---- Devices and preferences ------------------------------------------------------------

  /** A token belongs to one Person: registering it again moves it to whoever signed in last. */
  async registerDevice(personId: string, platform: PushPlatform, token: string, locale?: Locale) {
    const language = locale ?? (await this.messages.localeFor({ personId }));
    await this.db
      .insert(pushDevices)
      .values({ personId, platform, token, locale: language })
      .onConflictDoUpdate({
        target: pushDevices.token,
        set: { personId, platform, locale: language },
      });
    return { platform, token, locale: language };
  }

  async removeDevice(personId: string, token: string) {
    await this.db
      .delete(pushDevices)
      .where(and(eq(pushDevices.personId, personId), eq(pushDevices.token, token)));
  }

  async preferences(personId: string) {
    const [row] = await this.db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.personId, personId));
    return { push: row?.push ?? true, email: row?.email ?? false };
  }

  async setPreferences(personId: string, input: { push: boolean; email: boolean }) {
    await this.db
      .insert(notificationPreferences)
      .values({ personId, ...input })
      .onConflictDoUpdate({
        target: notificationPreferences.personId,
        set: { ...input, updatedAt: new Date() },
      });
    return input;
  }
}

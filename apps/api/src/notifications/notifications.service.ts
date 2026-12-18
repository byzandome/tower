import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { DB, MAILER } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  notificationPreferences,
  notifications,
  people,
  type PushPlatform,
  pushDevices,
} from "../db/schema/index.ts";
import type { Mailer } from "../mail/mailer.ts";
import { PUSH_PROVIDER, type PushProvider } from "./push-provider.ts";

export interface NotifyInput {
  organizationId: string;
  personIds: string[];
  /** A stable code the clients turn into text, an icon and a screen. */
  kind: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(PUSH_PROVIDER) private readonly push: PushProvider,
  ) {}

  /**
   * Puts the notification in each inbox, then pushes and emails those who want it. The inbox is
   * written before this returns; `delivery` resolves when the push and email attempts are over, and
   * callers on a request path need not wait for it. A failing channel never fails the caller.
   */
  async notify(input: NotifyInput) {
    const personIds = [...new Set(input.personIds)];
    if (personIds.length === 0) return { delivery: Promise.resolve() };
    await this.db.insert(notifications).values(
      personIds.map((personId) => ({
        organizationId: input.organizationId,
        personId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        data: input.data ?? {},
      })),
    );
    const delivery = this.deliver(personIds, input).catch((error: unknown) =>
      this.logger.error(`delivery failed: ${String(error)}`),
    );
    return { delivery };
  }

  private async deliver(personIds: string[], input: NotifyInput) {
    const prefs = await this.db
      .select()
      .from(notificationPreferences)
      .where(inArray(notificationPreferences.personId, personIds));
    const pref = (id: string) => prefs.find((p) => p.personId === id);
    const pushIds = personIds.filter((id) => pref(id)?.push ?? true);
    const emailIds = personIds.filter((id) => pref(id)?.email ?? false);

    if (pushIds.length > 0) {
      const devices = await this.db
        .select()
        .from(pushDevices)
        .where(inArray(pushDevices.personId, pushIds));
      const message = { title: input.title, body: input.body, data: input.data ?? {} };
      const dead: string[] = [];
      await Promise.allSettled(
        devices.map(async (device) => {
          try {
            if ((await this.push.send(device, message)) === "invalid") dead.push(device.token);
          } catch (error) {
            this.logger.warn(`push failed for ${device.platform}: ${String(error)}`);
          }
        }),
      );
      if (dead.length > 0)
        await this.db.delete(pushDevices).where(inArray(pushDevices.token, dead));
    }
    if (emailIds.length > 0) {
      const recipients = await this.db
        .select({ email: people.email })
        .from(people)
        .where(inArray(people.id, emailIds));
      await Promise.allSettled(
        recipients.map((r) =>
          this.mailer.send({ to: r.email, subject: input.title, text: input.body }),
        ),
      );
    }
  }

  // ---- Inbox ---------------------------------------------------------------------------

  inbox(personId: string, options: { unreadOnly: boolean; limit: number; before?: Date }) {
    return this.db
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
    return row;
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
  async registerDevice(personId: string, platform: PushPlatform, token: string) {
    await this.db
      .insert(pushDevices)
      .values({ personId, platform, token })
      .onConflictDoUpdate({ target: pushDevices.token, set: { personId, platform } });
    return { platform, token };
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

import { Inject, Injectable } from "@nestjs/common";
import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { reservations } from "../db/schema/index.ts";
import { NotificationsService } from "./notifications.service.ts";

export const START_REMINDER_MINUTES = 15;
export const END_REMINDER_MINUTES = 10;
const MINUTE = 60_000;

/** Reminds a Member before their Reservation starts and before it ends. */
@Injectable()
export class RemindersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Safe to run often and from several instances: a reminder is claimed with a conditional update
   * before it is sent, so each is sent at most once.
   */
  async sendDue(now = new Date()) {
    const starting = await this.db
      .update(reservations)
      .set({ startReminderSentAt: now })
      .where(
        and(
          eq(reservations.status, "confirmed"),
          isNull(reservations.startReminderSentAt),
          gt(reservations.startsAt, now),
          lte(reservations.startsAt, new Date(now.getTime() + START_REMINDER_MINUTES * MINUTE)),
        ),
      )
      .returning();
    const ending = await this.db
      .update(reservations)
      .set({ endReminderSentAt: now })
      .where(
        and(
          eq(reservations.status, "confirmed"),
          isNull(reservations.endReminderSentAt),
          lte(reservations.startsAt, now),
          gt(reservations.endsAt, now),
          lte(reservations.endsAt, new Date(now.getTime() + END_REMINDER_MINUTES * MINUTE)),
        ),
      )
      .returning();

    for (const r of starting)
      await this.notifications.notify({
        organizationId: r.organizationId,
        personIds: [r.personId],
        kind: "reservation.starting",
        title: "Your reservation starts soon",
        body: `It starts at ${r.startsAt.toISOString()}`,
        data: { reservationId: r.id, startsAt: r.startsAt.toISOString() },
      });
    for (const r of ending)
      await this.notifications.notify({
        organizationId: r.organizationId,
        personIds: [r.personId],
        kind: "reservation.ending",
        title: "Your reservation ends soon",
        body: `It ends at ${r.endsAt.toISOString()}`,
        data: { reservationId: r.id, endsAt: r.endsAt.toISOString() },
      });
    return { starting: starting.length, ending: ending.length };
  }
}

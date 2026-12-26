import { type Database, instant } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { NotificationsService } from "./notifications.service.ts";

export const START_REMINDER_MINUTES = 15;
export const END_REMINDER_MINUTES = 10;
const MINUTE = 60_000;

/** Reminds a Member before their Reservation starts and before it ends. */
export class RemindersService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly notifications: NotificationsService = inject(NotificationsService),
  ) {}

  /**
   * Safe to run often and from several instances: a reminder is claimed with a conditional update
   * before it is sent, so each is sent at most once.
   */
  async sendDue(now = new Date()) {
    const reservation = this.db.sql.public.reservations.columns;
    const due = {
      id: reservation.id,
      organizationId: reservation.organization_id,
      personId: reservation.person_id,
      startsAt: reservation.starts_at,
      endsAt: reservation.ends_at,
    };
    const at = instant(now);
    const startWindow = new Date(now.getTime() + START_REMINDER_MINUTES * MINUTE);
    const endWindow = new Date(now.getTime() + END_REMINDER_MINUTES * MINUTE);
    const starting = await this.db.query(
      this.db.raw.sql`
      UPDATE reservations SET start_reminder_sent_at = ${at}
      WHERE status = 'confirmed' AND start_reminder_sent_at IS NULL
        AND starts_at > ${at} AND starts_at <= ${instant(startWindow)}
      RETURNING id, organization_id AS "organizationId", person_id AS "personId",
        starts_at AS "startsAt", ends_at AS "endsAt"`
        .returnsRow(due)
        .build(),
    );
    const ending = await this.db.query(
      this.db.raw.sql`
      UPDATE reservations SET end_reminder_sent_at = ${at}
      WHERE status = 'confirmed' AND end_reminder_sent_at IS NULL
        AND starts_at <= ${at} AND ends_at > ${at} AND ends_at <= ${instant(endWindow)}
      RETURNING id, organization_id AS "organizationId", person_id AS "personId",
        starts_at AS "startsAt", ends_at AS "endsAt"`
        .returnsRow(due)
        .build(),
    );

    for (const r of starting)
      await this.notifications.notify({
        organizationId: r.organizationId,
        personIds: [r.personId],
        kind: "reservation.starting",
        data: { reservationId: r.id, startsAt: r.startsAt.toISOString() },
      });
    for (const r of ending)
      await this.notifications.notify({
        organizationId: r.organizationId,
        personIds: [r.personId],
        kind: "reservation.ending",
        data: { reservationId: r.id, endsAt: r.endsAt.toISOString() },
      });
    return { starting: starting.length, ending: ending.length };
  }
}

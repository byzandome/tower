import { and, or } from "@prisma/orm-postgres/orm-client";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { BadRequestException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { Database } from "../db/client.ts";

const DAY = 86_400_000;

export interface PolicyInput {
  notificationsDays: number;
  accessRequestsDays: number;
  invitationsDays: number;
  messagesDays: number;
  bookingDetailsMonths: number;
  /** Null keeps Audit Records forever. */
  auditMonths: number | null;
}

export interface PurgeResult {
  dryRun: boolean;
  notifications: number;
  accessRequests: number;
  invitations: number;
  messages: number;
  reservationDetails: number;
  requestDetails: number;
  auditRecords: number;
}

const monthsAgo = (now: Date, months: number) => {
  const date = new Date(now);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date;
};

export class RetentionService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  async policy(organizationId: string) {
    const row = await this.db.orm.public.RetentionPolicies.whereUnique({ organizationId }).first();
    return (
      row ?? {
        organizationId,
        notificationsDays: 180,
        accessRequestsDays: 365,
        invitationsDays: 90,
        messagesDays: 180,
        bookingDetailsMonths: 24,
        auditMonths: null,
        lastRunAt: null,
        updatedAt: null,
      }
    );
  }

  async setPolicy(organizationId: string, actorId: string, input: PolicyInput) {
    return this.db.transaction(async (tx) => {
      const policy = await tx.orm.public.RetentionPolicies.upsert({
        create: { organizationId, ...input },
        update: { ...input, updatedAt: new Date() },
        conflictOn: ["organizationId"],
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "retention.policy_set",
        subject: { type: "organization", id: organizationId },
        metadata: { ...input },
      });
      return policy;
    });
  }

  /** Runs the purge now, for an Organization. With `dryRun` it only counts what would go. */
  async run(
    organizationId: string,
    actor: { kind: "person"; personId: string } | { kind: "system" },
    options: { dryRun: boolean; now?: Date },
  ): Promise<PurgeResult> {
    const now = options.now ?? new Date();
    const policy = await this.policy(organizationId);
    if (policy.auditMonths !== null && policy.auditMonths < 12)
      throw new BadRequestException("Audit records are kept for at least a year");
    return this.db.transaction(async (tx) => {
      const { public: rows } = tx.orm;
      const ago = (days: number) => new Date(now.getTime() - days * DAY);
      const detailsCutoff = monthsAgo(now, policy.bookingDetailsMonths);
      const invitationsCutoff = ago(policy.invitationsDays);

      const oldNotifications = rows.Notifications.where({ organizationId }).where((r) =>
        r.createdAt.lt(ago(policy.notificationsDays)),
      );
      const oldAccessRequests = rows.AccessRequests.where({ organizationId }).where((r) =>
        and(r.status.neq("pending"), r.decidedAt.lt(ago(policy.accessRequestsDays))),
      );
      const oldInvitations = rows.Invitations.where({ organizationId }).where((r) =>
        or(
          r.expiresAt.lt(invitationsCutoff),
          r.acceptedAt.lt(invitationsCutoff),
          r.revokedAt.lt(invitationsCutoff),
        ),
      );
      const oldMessages = rows.Messages.where({ organizationId }).where((r) =>
        r.createdAt.lt(ago(policy.messagesDays)),
      );
      const oldReservations = rows.Reservations.where({ organizationId }).where((r, { fns }) =>
        and(r.endsAt.lt(detailsCutoff), fns.raw`${r.fields} <> '{}'::jsonb`.returns("pg/bool@1")),
      );
      const oldRequests = rows.ServiceRequests.where({ organizationId }).where((r, { fns }) =>
        and(
          r.closedAt.lt(detailsCutoff),
          or(fns.raw`${r.fields} <> '{}'::jsonb`.returns("pg/bool@1"), r.note.isNotNull()),
        ),
      );

      // Counts when it is a dry run, otherwise does the work and counts the rows it touched.
      const tally = async (
        counted: () => Promise<{ total: number }>,
        act: () => Promise<number>,
      ) => (options.dryRun ? (await counted()).total : act());

      const result: PurgeResult = {
        dryRun: options.dryRun,
        notifications: await tally(
          () => oldNotifications.aggregate((agg) => ({ total: agg.count() })),
          () => oldNotifications.deleteAndCount(),
        ),
        accessRequests: await tally(
          () => oldAccessRequests.aggregate((agg) => ({ total: agg.count() })),
          () => oldAccessRequests.deleteAndCount(),
        ),
        invitations: await tally(
          () => oldInvitations.aggregate((agg) => ({ total: agg.count() })),
          () => oldInvitations.deleteAndCount(),
        ),
        messages: await tally(
          () => oldMessages.aggregate((agg) => ({ total: agg.count() })),
          () => oldMessages.deleteAndCount(),
        ),
        reservationDetails: await tally(
          () => oldReservations.aggregate((agg) => ({ total: agg.count() })),
          () => oldReservations.updateAndCount({ fields: {} }),
        ),
        requestDetails: await tally(
          () => oldRequests.aggregate((agg) => ({ total: agg.count() })),
          () => oldRequests.updateAndCount({ fields: {}, note: null }),
        ),
        auditRecords: 0,
      };

      if (policy.auditMonths !== null) {
        const cutoff = monthsAgo(now, policy.auditMonths);
        const oldRecords = rows.AuditRecords.where({ organizationId }).where((r) =>
          r.occurredAt.lt(cutoff),
        );
        result.auditRecords = await tally(
          () => oldRecords.aggregate((agg) => ({ total: agg.count() })),
          async () => {
            // The only place that opens the exception the database allows for Audit Records.
            const allow = (value: "on" | "off") =>
              tx.query(
                tx.raw.sql`select set_config('tower.audit_purge', ${value}, true) as value`
                  .returnsRow({ value: "pg/text@1" })
                  .build(),
              );
            await allow("on");
            const gone = await oldRecords.deleteAndCount();
            await allow("off");
            return gone;
          },
        );
      }

      if (!options.dryRun) {
        await tx.orm.public.RetentionPolicies.upsert({
          create: { organizationId, lastRunAt: now },
          update: { lastRunAt: now },
          conflictOn: ["organizationId"],
        });
        await this.audit.record(tx, {
          organizationId,
          actor,
          action: "retention.ran",
          subject: { type: "organization", id: organizationId },
          metadata: { ...result },
        });
      }
      return result;
    });
  }

  /**
   * Runs the purge for every Organization whose last run is over a day old. A run is claimed
   * with a conditional update first, so instances never purge the same Organization twice.
   */
  async runDue(now = new Date()) {
    const orgs = await this.db.orm.public.Organizations.select("id").all();
    let ran = 0;
    for (const { id } of orgs) {
      await this.db.orm.public.RetentionPolicies.createAndCount([{ organizationId: id }], {
        onConflict: "skip",
      });
      const claimed = await this.db.orm.public.RetentionPolicies.where({ organizationId: id })
        .where((r) => or(r.lastRunAt.isNull(), r.lastRunAt.lt(new Date(now.getTime() - DAY))))
        .updateAndCount({ lastRunAt: now });
      if (claimed === 0) continue;
      await this.run(id, { kind: "system" }, { dryRun: false, now });
      ran++;
    }
    // Messages of no organization (sign-in links) follow the default period.
    await this.db.orm.public.Messages.where({ organizationId: null })
      .where((r) => r.createdAt.lt(new Date(now.getTime() - 180 * DAY)))
      .deleteAndCount();
    return { ran };
  }
}

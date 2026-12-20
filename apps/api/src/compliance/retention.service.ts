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
    const row = await this.db.retentionPolicies.findUnique({ where: { organizationId } });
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
    return this.db.$transaction(async (tx) => {
      const policy = await tx.retentionPolicies.upsert({
        where: { organizationId },
        create: { organizationId, ...input },
        update: { ...input, updatedAt: new Date() },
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
    return this.db.$transaction(async (tx) => {
      // Counts when it is a dry run, otherwise does the work and counts the rows it touched.
      const tally = async (
        counted: () => Promise<number>,
        act: () => Promise<{ count: number }>,
      ) => (options.dryRun ? counted() : (await act()).count);
      const ago = (days: number) => new Date(now.getTime() - days * DAY);

      const notificationsWhere = {
        organizationId,
        createdAt: { lt: ago(policy.notificationsDays) },
      };
      const accessWhere = {
        organizationId,
        status: { not: "pending" as const },
        decidedAt: { lt: ago(policy.accessRequestsDays) },
      };
      const invitationsCutoff = ago(policy.invitationsDays);
      const invitationsWhere = {
        organizationId,
        OR: [
          { expiresAt: { lt: invitationsCutoff } },
          { acceptedAt: { lt: invitationsCutoff } },
          { revokedAt: { lt: invitationsCutoff } },
        ],
      };
      const messagesWhere = { organizationId, createdAt: { lt: ago(policy.messagesDays) } };
      const detailsCutoff = monthsAgo(now, policy.bookingDetailsMonths);
      const reservationsWhere = {
        organizationId,
        endsAt: { lt: detailsCutoff },
        fields: { not: {} },
      };
      const requestsWhere = {
        organizationId,
        closedAt: { lt: detailsCutoff },
        OR: [{ fields: { not: {} } }, { note: { not: null } }],
      };

      const result: PurgeResult = {
        dryRun: options.dryRun,
        notifications: await tally(
          () => tx.notifications.count({ where: notificationsWhere }),
          () => tx.notifications.deleteMany({ where: notificationsWhere }),
        ),
        accessRequests: await tally(
          () => tx.accessRequests.count({ where: accessWhere }),
          () => tx.accessRequests.deleteMany({ where: accessWhere }),
        ),
        invitations: await tally(
          () => tx.invitations.count({ where: invitationsWhere }),
          () => tx.invitations.deleteMany({ where: invitationsWhere }),
        ),
        messages: await tally(
          () => tx.messages.count({ where: messagesWhere }),
          () => tx.messages.deleteMany({ where: messagesWhere }),
        ),
        reservationDetails: await tally(
          () => tx.reservations.count({ where: reservationsWhere }),
          () => tx.reservations.updateMany({ where: reservationsWhere, data: { fields: {} } }),
        ),
        requestDetails: await tally(
          () => tx.serviceRequests.count({ where: requestsWhere }),
          () =>
            tx.serviceRequests.updateMany({
              where: requestsWhere,
              data: { fields: {}, note: null },
            }),
        ),
        auditRecords: 0,
      };

      if (policy.auditMonths !== null) {
        const auditWhere = {
          organizationId,
          occurredAt: { lt: monthsAgo(now, policy.auditMonths) },
        };
        result.auditRecords = await tally(
          () => tx.auditRecords.count({ where: auditWhere }),
          async () => {
            // The only place that opens the exception the database allows for Audit Records.
            await tx.$queryRaw`select set_config('tower.audit_purge', 'on', true)`;
            const gone = await tx.auditRecords.deleteMany({ where: auditWhere });
            await tx.$queryRaw`select set_config('tower.audit_purge', 'off', true)`;
            return gone;
          },
        );
      }

      if (!options.dryRun) {
        await tx.retentionPolicies.upsert({
          where: { organizationId },
          create: { organizationId, lastRunAt: now },
          update: { lastRunAt: now },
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
    const orgs = await this.db.organizations.findMany({ select: { id: true } });
    let ran = 0;
    for (const { id } of orgs) {
      await this.db.retentionPolicies.createMany({
        data: [{ organizationId: id }],
        skipDuplicates: true,
      });
      const claimed = await this.db.retentionPolicies.updateMany({
        where: {
          organizationId: id,
          OR: [{ lastRunAt: null }, { lastRunAt: { lt: new Date(now.getTime() - DAY) } }],
        },
        data: { lastRunAt: now },
      });
      if (claimed.count === 0) continue;
      await this.run(id, { kind: "system" }, { dryRun: false, now });
      ran++;
    }
    // Messages of no organization (sign-in links) follow the default period.
    await this.db.messages.deleteMany({
      where: { organizationId: null, createdAt: { lt: new Date(now.getTime() - 180 * DAY) } },
    });
    return { ran };
  }
}

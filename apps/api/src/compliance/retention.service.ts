import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { and, eq, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  accessRequests,
  auditRecords,
  invitations,
  messages,
  notifications,
  organizations,
  reservations,
  retentionPolicies,
  serviceRequests,
} from "../db/schema/index.ts";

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

@Injectable()
export class RetentionService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async policy(organizationId: string) {
    const [row] = await this.db
      .select()
      .from(retentionPolicies)
      .where(eq(retentionPolicies.organizationId, organizationId));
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
      const [policy] = await tx
        .insert(retentionPolicies)
        .values({ organizationId, ...input })
        .onConflictDoUpdate({
          target: retentionPolicies.organizationId,
          set: { ...input, updatedAt: new Date() },
        })
        .returning();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "retention.policy_set",
        subject: { type: "organization", id: organizationId },
        metadata: { ...input },
      });
      return policy!;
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
      // Counts when it is a dry run, otherwise does the work and counts the rows it touched.
      const count = async (table: PgTable, where: SQL | undefined, act: () => Promise<number>) => {
        if (!options.dryRun) return act();
        const [row] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(table)
          .where(where);
        return row!.n;
      };

      const notificationsWhere = and(
        eq(notifications.organizationId, organizationId),
        lt(notifications.createdAt, new Date(now.getTime() - policy.notificationsDays * DAY)),
      );
      const accessWhere = and(
        eq(accessRequests.organizationId, organizationId),
        ne(accessRequests.status, "pending"),
        lt(accessRequests.decidedAt, new Date(now.getTime() - policy.accessRequestsDays * DAY)),
      );
      const invitationsCutoff = new Date(now.getTime() - policy.invitationsDays * DAY);
      const invitationsWhere = and(
        eq(invitations.organizationId, organizationId),
        or(
          lt(invitations.expiresAt, invitationsCutoff),
          lt(invitations.acceptedAt, invitationsCutoff),
          lt(invitations.revokedAt, invitationsCutoff),
        ),
      );
      const messagesWhere = and(
        eq(messages.organizationId, organizationId),
        lt(messages.createdAt, new Date(now.getTime() - policy.messagesDays * DAY)),
      );
      const detailsCutoff = monthsAgo(now, policy.bookingDetailsMonths);
      const reservationsWhere = and(
        eq(reservations.organizationId, organizationId),
        lt(reservations.endsAt, detailsCutoff),
        sql`${reservations.fields} <> '{}'::jsonb`,
      );
      const requestsWhere = and(
        eq(serviceRequests.organizationId, organizationId),
        isNotNull(serviceRequests.closedAt),
        lt(serviceRequests.closedAt, detailsCutoff),
        or(sql`${serviceRequests.fields} <> '{}'::jsonb`, isNotNull(serviceRequests.note)),
      );

      const result: PurgeResult = {
        dryRun: options.dryRun,
        notifications: await count(
          notifications,
          notificationsWhere,
          async () =>
            (
              await tx
                .delete(notifications)
                .where(notificationsWhere)
                .returning({ id: notifications.id })
            ).length,
        ),
        accessRequests: await count(
          accessRequests,
          accessWhere,
          async () =>
            (
              await tx
                .delete(accessRequests)
                .where(accessWhere)
                .returning({ id: accessRequests.id })
            ).length,
        ),
        invitations: await count(
          invitations,
          invitationsWhere,
          async () =>
            (await tx.delete(invitations).where(invitationsWhere).returning({ id: invitations.id }))
              .length,
        ),
        messages: await count(
          messages,
          messagesWhere,
          async () =>
            (await tx.delete(messages).where(messagesWhere).returning({ id: messages.id })).length,
        ),
        reservationDetails: await count(
          reservations,
          reservationsWhere,
          async () =>
            (
              await tx
                .update(reservations)
                .set({ fields: {} })
                .where(reservationsWhere)
                .returning({ id: reservations.id })
            ).length,
        ),
        requestDetails: await count(
          serviceRequests,
          requestsWhere,
          async () =>
            (
              await tx
                .update(serviceRequests)
                .set({ fields: {}, note: null })
                .where(requestsWhere)
                .returning({ id: serviceRequests.id })
            ).length,
        ),
        auditRecords: 0,
      };

      if (policy.auditMonths !== null) {
        const auditWhere = and(
          eq(auditRecords.organizationId, organizationId),
          lt(auditRecords.occurredAt, monthsAgo(now, policy.auditMonths)),
        );
        result.auditRecords = await count(auditRecords, auditWhere, async () => {
          // The only place that opens the exception the database allows for Audit Records.
          await tx.execute(sql`select set_config('tower.audit_purge', 'on', true)`);
          const gone = await tx
            .delete(auditRecords)
            .where(auditWhere)
            .returning({ id: auditRecords.id });
          await tx.execute(sql`select set_config('tower.audit_purge', 'off', true)`);
          return gone.length;
        });
      }

      if (!options.dryRun) {
        await tx
          .insert(retentionPolicies)
          .values({ organizationId, lastRunAt: now })
          .onConflictDoUpdate({
            target: retentionPolicies.organizationId,
            set: { lastRunAt: now },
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
    const orgs = await this.db.select({ id: organizations.id }).from(organizations);
    let ran = 0;
    for (const { id } of orgs) {
      await this.db.insert(retentionPolicies).values({ organizationId: id }).onConflictDoNothing();
      const [claimed] = await this.db
        .update(retentionPolicies)
        .set({ lastRunAt: now })
        .where(
          and(
            eq(retentionPolicies.organizationId, id),
            or(
              sql`${retentionPolicies.lastRunAt} is null`,
              lt(retentionPolicies.lastRunAt, new Date(now.getTime() - DAY)),
            ),
          ),
        )
        .returning({ id: retentionPolicies.organizationId });
      if (!claimed) continue;
      await this.run(id, { kind: "system" }, { dryRun: false, now });
      ran++;
    }
    // Messages of no organization (sign-in links) follow the default period.
    await this.db
      .delete(messages)
      .where(
        and(
          isNull(messages.organizationId),
          lt(messages.createdAt, new Date(now.getTime() - 180 * DAY)),
        ),
      );
    return { ran };
  }
}

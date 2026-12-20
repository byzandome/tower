import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import type { Database, Executor } from "../db/client.ts";
import type { AuditActorKind } from "../db/enums.ts";

export interface AuditEntry {
  organizationId: string | null;
  actor: { kind: "person"; personId: string } | { kind: Exclude<AuditActorKind, "person"> };
  action: string;
  subject: { type: string; id: string };
  /** References and codes only. Never personal data: entries outlive the Person they mention. */
  metadata?: Record<string, unknown>;
}

export class AuditService {
  constructor(private readonly db: Database = inject(DB)) {}

  /** Pass the transaction of the audited action so the entry commits or rolls back with it. */
  async record(executor: Pick<Executor, "auditRecords">, entry: AuditEntry) {
    await executor.auditRecords.create({
      data: {
        organizationId: entry.organizationId,
        actorKind: entry.actor.kind,
        actorPersonId: entry.actor.kind === "person" ? entry.actor.personId : null,
        action: entry.action,
        subjectType: entry.subject.type,
        subjectId: entry.subject.id,
        metadata: (entry.metadata ?? {}) as object,
      },
    });
  }

  /** Newest first. `before` is the `occurredAt` of the last item of the previous page. */
  list(organizationId: string, options: { limit: number; before?: Date }) {
    return this.db.auditRecords.findMany({
      where: { organizationId, ...(options.before ? { occurredAt: { lt: options.before } } : {}) },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: options.limit,
    });
  }
}

import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { type Database, type Executor, json } from "../db/client.ts";
import type { AuditActorKind } from "../db/enums.ts";

export interface AuditEntry {
  organizationId: string | null;
  actor: { kind: "person"; personId: string } | { kind: Exclude<AuditActorKind, "person"> };
  action: string;
  subject: { type: string; id: string };
  /** References and codes only. Never personal data: entries outlive the Person they mention. */
  metadata?: Record<string, unknown>;
  /** What a private owner does with their Unit: kept, but not shown to Staff (ADR 0026). */
  private?: boolean;
}

export class AuditService {
  constructor(private readonly db: Database = inject(DB)) {}

  /** Pass the transaction of the audited action so the entry commits or rolls back with it. */
  async record(executor: Executor, entry: AuditEntry) {
    await executor.orm.public.AuditRecords.create({
      organizationId: entry.organizationId,
      actorKind: entry.actor.kind,
      actorPersonId: entry.actor.kind === "person" ? entry.actor.personId : null,
      action: entry.action,
      subjectType: entry.subject.type,
      subjectId: entry.subject.id,
      metadata: json(entry.metadata ?? {}),
      isPrivate: entry.private ?? false,
    });
  }

  /** What Staff may see, newest first. `before` is the `occurredAt` of the last item of the previous page. */
  list(organizationId: string, options: { limit: number; before?: Date }) {
    return this.db.orm.public.AuditRecords.where({ organizationId, isPrivate: false })
      .select(
        "id",
        "organizationId",
        "actorKind",
        "actorPersonId",
        "action",
        "subjectType",
        "subjectId",
        "metadata",
        "occurredAt",
      )
      .with((q) => options.before && q.where((r) => r.occurredAt.lt(options.before!)))
      .orderBy([(r) => r.occurredAt.desc(), (r) => r.id.desc()])
      .limit(options.limit)
      .all();
  }
}

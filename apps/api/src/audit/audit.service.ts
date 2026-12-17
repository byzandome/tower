import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, lt } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { type AuditActorKind, auditRecords } from "../db/schema/index.ts";

export interface AuditEntry {
  organizationId: string | null;
  actor: { kind: "person"; personId: string } | { kind: Exclude<AuditActorKind, "person"> };
  action: string;
  subject: { type: string; id: string };
  /** References and codes only. Never personal data: entries outlive the Person they mention. */
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Pass the transaction of the audited action so the entry commits or rolls back with it. */
  async record(executor: Pick<Database, "insert">, entry: AuditEntry) {
    await executor.insert(auditRecords).values({
      organizationId: entry.organizationId,
      actorKind: entry.actor.kind,
      actorPersonId: entry.actor.kind === "person" ? entry.actor.personId : null,
      action: entry.action,
      subjectType: entry.subject.type,
      subjectId: entry.subject.id,
      metadata: entry.metadata ?? {},
    });
  }

  /** Newest first. `before` is the `occurredAt` of the last item of the previous page. */
  list(organizationId: string, options: { limit: number; before?: Date }) {
    return this.db
      .select()
      .from(auditRecords)
      .where(
        and(
          eq(auditRecords.organizationId, organizationId),
          options.before ? lt(auditRecords.occurredAt, options.before) : undefined,
        ),
      )
      .orderBy(desc(auditRecords.occurredAt), desc(auditRecords.id))
      .limit(options.limit);
  }
}

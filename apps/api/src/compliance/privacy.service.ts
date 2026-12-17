import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, desc, eq, max } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import {
  clientAccountMembers,
  consents,
  memberships,
  organizations,
  privacyNotices,
} from "../db/schema/index.ts";

const UNIQUE_VIOLATION = "23505";
const isUniqueViolation = (error: unknown): boolean => {
  const cause = (error as { cause?: { code?: string }; code?: string }) ?? {};
  return (cause.cause?.code ?? cause.code) === UNIQUE_VIOLATION;
};

@Injectable()
export class PrivacyService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** Publishes the next version. Earlier versions stay readable: Consents point at them. */
  async publish(organizationId: string, actorId: string, content: string) {
    // A concurrent publish loses the unique (organization, version) race; retry once.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.db.transaction(async (tx) => {
          const [{ latest } = { latest: null }] = await tx
            .select({ latest: max(privacyNotices.version) })
            .from(privacyNotices)
            .where(eq(privacyNotices.organizationId, organizationId));
          const [notice] = await tx
            .insert(privacyNotices)
            .values({
              organizationId,
              version: (latest ?? 0) + 1,
              content,
              publishedBy: actorId,
            })
            .returning();
          await this.audit.record(tx, {
            organizationId,
            actor: { kind: "person", personId: actorId },
            action: "privacy_notice.published",
            subject: { type: "privacy_notice", id: notice!.id },
            metadata: { version: notice!.version },
          });
          return notice!;
        });
      } catch (error) {
        if (!isUniqueViolation(error) || attempt === 1) throw error;
      }
    }
    throw new ConflictException("Could not publish the notice");
  }

  list(organizationId: string) {
    return this.db
      .select()
      .from(privacyNotices)
      .where(eq(privacyNotices.organizationId, organizationId))
      .orderBy(desc(privacyNotices.version));
  }

  /** The current notice and whether this Person already accepted it. */
  async current(organizationId: string, personId: string) {
    await this.assertRelated(organizationId, personId);
    const notice = await this.latest(organizationId);
    if (!notice)
      throw new NotFoundException("This organization has not published a privacy notice");
    return { ...notice, accepted: await this.hasAccepted(notice.id, personId) };
  }

  /** Accepts the current version only; a stale version is refused so nobody consents to old text by accident. */
  async accept(organizationId: string, personId: string, version: number) {
    await this.assertRelated(organizationId, personId);
    const notice = await this.latest(organizationId);
    if (!notice)
      throw new NotFoundException("This organization has not published a privacy notice");
    if (notice.version !== version)
      throw new ConflictException("A newer privacy notice is in force; read it before accepting");
    await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(consents)
        .values({ organizationId, privacyNoticeId: notice.id, personId })
        .onConflictDoNothing()
        .returning({ id: consents.id });
      if (!created) return;
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId },
        action: "consent.recorded",
        subject: { type: "privacy_notice", id: notice.id },
        metadata: { version: notice.version },
      });
    });
  }

  /** Organizations of this Person whose current notice they have not accepted yet. */
  async pending(personId: string) {
    const [staff, members] = await Promise.all([
      this.db
        .select({ organizationId: memberships.organizationId })
        .from(memberships)
        .where(eq(memberships.personId, personId)),
      this.db
        .select({ organizationId: clientAccountMembers.organizationId })
        .from(clientAccountMembers)
        .where(eq(clientAccountMembers.personId, personId)),
    ]);
    const ids = [...new Set([...staff, ...members].map((r) => r.organizationId))];
    const result: { organizationId: string; organizationName: string; version: number }[] = [];
    for (const organizationId of ids) {
      const notice = await this.latest(organizationId);
      if (!notice || (await this.hasAccepted(notice.id, personId))) continue;
      const [organization] = await this.db
        .select({ name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, organizationId));
      result.push({
        organizationId,
        organizationName: organization!.name,
        version: notice.version,
      });
    }
    return result;
  }

  private async latest(organizationId: string) {
    const [notice] = await this.db
      .select()
      .from(privacyNotices)
      .where(eq(privacyNotices.organizationId, organizationId))
      .orderBy(desc(privacyNotices.version))
      .limit(1);
    return notice;
  }

  private async hasAccepted(noticeId: string, personId: string) {
    const [row] = await this.db
      .select({ id: consents.id })
      .from(consents)
      .where(and(eq(consents.privacyNoticeId, noticeId), eq(consents.personId, personId)));
    return Boolean(row);
  }

  /** Staff or a Member of one of its Client Accounts: nobody else has a relationship to consent for. */
  private async assertRelated(organizationId: string, personId: string) {
    const [staff] = await this.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
      );
    if (staff) return;
    const [member] = await this.db
      .select({ id: clientAccountMembers.id })
      .from(clientAccountMembers)
      .where(
        and(
          eq(clientAccountMembers.organizationId, organizationId),
          eq(clientAccountMembers.personId, personId),
        ),
      );
    if (!member) throw new ForbiddenException();
  }
}

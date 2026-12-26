import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { ConflictException, ForbiddenException, NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { Database } from "../db/client.ts";
import { isUniqueViolation } from "../db/errors.ts";

export class PrivacyService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  /** Publishes the next version. Earlier versions stay readable: Consents point at them. */
  async publish(organizationId: string, actorId: string, content: string) {
    // A concurrent publish loses the unique (organization, version) race; retry once.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.db.transaction(async (tx) => {
          const { latest } = await tx.orm.public.PrivacyNotices.where({ organizationId }).aggregate(
            (agg) => ({ latest: agg.max("version") }),
          );
          const notice = await tx.orm.public.PrivacyNotices.create({
            organizationId,
            version: (latest ?? 0) + 1,
            content,
            publishedBy: actorId,
          });
          await this.audit.record(tx, {
            organizationId,
            actor: { kind: "person", personId: actorId },
            action: "privacy_notice.published",
            subject: { type: "privacy_notice", id: notice.id },
            metadata: { version: notice.version },
          });
          return notice;
        });
      } catch (error) {
        if (!isUniqueViolation(error) || attempt === 1) throw error;
      }
    }
    throw new ConflictException("Could not publish the notice");
  }

  list(organizationId: string) {
    return this.db.orm.public.PrivacyNotices.where({ organizationId })
      .orderBy((r) => r.version.desc())
      .all();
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
      const created = await tx.orm.public.Consents.createAndCount(
        [{ organizationId, privacyNoticeId: notice.id, personId }],
        { onConflict: "skip" },
      );
      if (created === 0) return;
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
      this.db.orm.public.Memberships.where({ personId }).select("organizationId").all(),
      this.db.orm.public.ClientAccountMembers.where({ personId }).select("organizationId").all(),
    ]);
    const ids = [...new Set([...staff, ...members].map((r) => r.organizationId))];
    const result: { organizationId: string; organizationName: string; version: number }[] = [];
    for (const organizationId of ids) {
      const notice = await this.latest(organizationId);
      if (!notice || (await this.hasAccepted(notice.id, personId))) continue;
      const organization = await this.db.orm.public.Organizations.whereUnique({
        id: organizationId,
      })
        .select("name")
        .firstOrThrow();
      result.push({
        organizationId,
        organizationName: organization.name,
        version: notice.version,
      });
    }
    return result;
  }

  private latest(organizationId: string) {
    return this.db.orm.public.PrivacyNotices.where({ organizationId })
      .orderBy((r) => r.version.desc())
      .first();
  }

  private async hasAccepted(noticeId: string, personId: string) {
    const row = await this.db.orm.public.Consents.where({ privacyNoticeId: noticeId, personId })
      .select("id")
      .first();
    return Boolean(row);
  }

  /** Staff or a Member of one of its Client Accounts: nobody else has a relationship to consent for. */
  private async assertRelated(organizationId: string, personId: string) {
    const staff = await this.db.orm.public.Memberships.where({ organizationId, personId })
      .select("id")
      .first();
    if (staff) return;
    const member = await this.db.orm.public.ClientAccountMembers.where({ organizationId, personId })
      .select("id")
      .first();
    if (!member) throw new ForbiddenException();
  }
}

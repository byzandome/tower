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
        return await this.db.$transaction(async (tx) => {
          const { _max } = await tx.privacyNotices.aggregate({
            where: { organizationId },
            _max: { version: true },
          });
          const notice = await tx.privacyNotices.create({
            data: {
              organizationId,
              version: (_max.version ?? 0) + 1,
              content,
              publishedBy: actorId,
            },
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
    return this.db.privacyNotices.findMany({
      where: { organizationId },
      orderBy: { version: "desc" },
    });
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
    await this.db.$transaction(async (tx) => {
      const created = await tx.consents.createMany({
        data: [{ organizationId, privacyNoticeId: notice.id, personId }],
        skipDuplicates: true,
      });
      if (created.count === 0) return;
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
      this.db.memberships.findMany({ where: { personId }, select: { organizationId: true } }),
      this.db.clientAccountMembers.findMany({
        where: { personId },
        select: { organizationId: true },
      }),
    ]);
    const ids = [...new Set([...staff, ...members].map((r) => r.organizationId))];
    const result: { organizationId: string; organizationName: string; version: number }[] = [];
    for (const organizationId of ids) {
      const notice = await this.latest(organizationId);
      if (!notice || (await this.hasAccepted(notice.id, personId))) continue;
      const organization = await this.db.organizations.findUniqueOrThrow({
        where: { id: organizationId },
        select: { name: true },
      });
      result.push({
        organizationId,
        organizationName: organization.name,
        version: notice.version,
      });
    }
    return result;
  }

  private latest(organizationId: string) {
    return this.db.privacyNotices.findFirst({
      where: { organizationId },
      orderBy: { version: "desc" },
    });
  }

  private async hasAccepted(noticeId: string, personId: string) {
    const row = await this.db.consents.findFirst({
      where: { privacyNoticeId: noticeId, personId },
      select: { id: true },
    });
    return Boolean(row);
  }

  /** Staff or a Member of one of its Client Accounts: nobody else has a relationship to consent for. */
  private async assertRelated(organizationId: string, personId: string) {
    const staff = await this.db.memberships.findFirst({
      where: { organizationId, personId },
      select: { id: true },
    });
    if (staff) return;
    const member = await this.db.clientAccountMembers.findFirst({
      where: { organizationId, personId },
      select: { id: true },
    });
    if (!member) throw new ForbiddenException();
  }
}

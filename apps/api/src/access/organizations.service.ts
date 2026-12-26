import { type Database, mustExist } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import type { Locale } from "../i18n/i18n.ts";
import { AuditService } from "../audit/audit.service.ts";
import { BASE_ROLES } from "./permissions.ts";

export class OrganizationsService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  /** Creates an Organization together with its base Roles, atomically. Only the platform does this. */
  async create(input: { name: string; slug: string; defaultLocale?: Locale }) {
    return this.db.transaction(async (tx) => {
      const organization = await tx.orm.public.Organizations.create(input);
      const created = await tx.orm.public.Roles.createAll(
        BASE_ROLES.map((role) => ({
          organizationId: organization.id,
          name: role.name,
          permissions: [...role.permissions],
          isBase: true,
        })),
      );
      await this.audit.record(tx, {
        organizationId: organization.id,
        actor: { kind: "platform" },
        action: "organization.created",
        subject: { type: "organization", id: organization.id },
      });
      return { organization, roles: created };
    });
  }

  /** The language of messages for people who have no account yet, such as invitees. */
  async setDefaultLocale(organizationId: string, actorId: string, locale: Locale) {
    return this.db.transaction(async (tx) => {
      const organization = mustExist(
        await tx.orm.public.Organizations.where({ id: organizationId }).updateFirst({
          defaultLocale: locale,
        }),
      );
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "organization.locale_set",
        subject: { type: "organization", id: organizationId },
        metadata: { locale },
      });
      return { id: organization.id, defaultLocale: organization.defaultLocale };
    });
  }
}

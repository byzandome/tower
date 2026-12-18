import type { Locale } from "../i18n/i18n.ts";
import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import { organizations, roles } from "../db/schema/index.ts";
import { BASE_ROLES } from "./permissions.ts";

@Injectable()
export class OrganizationsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** Creates an Organization together with its base Roles, atomically. Only the platform does this. */
  async create(input: { name: string; slug: string; defaultLocale?: Locale }) {
    return this.db.transaction(async (tx) => {
      const [organization] = await tx.insert(organizations).values(input).returning();
      const created = await tx
        .insert(roles)
        .values(
          BASE_ROLES.map((role) => ({
            organizationId: organization!.id,
            name: role.name,
            permissions: [...role.permissions],
            isBase: true,
          })),
        )
        .returning();
      await this.audit.record(tx, {
        organizationId: organization!.id,
        actor: { kind: "platform" },
        action: "organization.created",
        subject: { type: "organization", id: organization!.id },
      });
      return { organization: organization!, roles: created };
    });
  }

  /** The language of messages for people who have no account yet, such as invitees. */
  async setDefaultLocale(organizationId: string, actorId: string, locale: Locale) {
    return this.db.transaction(async (tx) => {
      const [organization] = await tx
        .update(organizations)
        .set({ defaultLocale: locale })
        .where(eq(organizations.id, organizationId))
        .returning();
      await this.audit.record(tx, {
        organizationId,
        actor: { kind: "person", personId: actorId },
        action: "organization.locale_set",
        subject: { type: "organization", id: organizationId },
        metadata: { locale },
      });
      return { id: organization!.id, defaultLocale: organization!.defaultLocale };
    });
  }
}

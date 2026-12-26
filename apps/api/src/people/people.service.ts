import { type Database, mustExist } from "../db/client.ts";
import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { Locale } from "../i18n/i18n.ts";

export class PeopleService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  async me(personId: string) {
    const person = await this.db.orm.public.People.whereUnique({ id: personId })
      .select("id", "name", "email", "locale")
      .first();
    if (!person) throw new NotFoundException("Person not found");
    return person;
  }

  /** The language of the account: the apps adopt it, and every message is written in it. */
  async setLocale(personId: string, locale: Locale) {
    return this.db.transaction(async (tx) => {
      const person = await tx.orm.public.People.whereUnique({ id: personId }).select("id").first();
      if (!person) throw new NotFoundException("Person not found");
      const updated = mustExist(
        await tx.orm.public.People.where({ id: personId }).select("locale").updateFirst({ locale }),
      );
      await this.audit.record(tx, {
        organizationId: null,
        actor: { kind: "person", personId },
        action: "person.locale_set",
        subject: { type: "person", id: personId },
        metadata: { locale },
      });
      return updated;
    });
  }
}

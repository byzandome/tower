import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import { NotFoundException } from "../http/errors.ts";
import { AuditService } from "../audit/audit.service.ts";
import type { Database } from "../db/client.ts";
import type { Locale } from "../i18n/i18n.ts";

export class PeopleService {
  constructor(
    private readonly db: Database = inject(DB),
    private readonly audit: AuditService = inject(AuditService),
  ) {}

  async me(personId: string) {
    const person = await this.db.people.findUnique({
      where: { id: personId },
      select: { id: true, name: true, email: true, locale: true },
    });
    if (!person) throw new NotFoundException("Person not found");
    return person;
  }

  /** The language of the account: the apps adopt it, and every message is written in it. */
  async setLocale(personId: string, locale: Locale) {
    return this.db.$transaction(async (tx) => {
      const person = await tx.people.findUnique({ where: { id: personId }, select: { id: true } });
      if (!person) throw new NotFoundException("Person not found");
      const updated = await tx.people.update({
        where: { id: personId },
        data: { locale },
        select: { locale: true },
      });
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

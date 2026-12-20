import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.ts";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { people } from "../db/schema/index.ts";
import type { Locale } from "../i18n/i18n.ts";

@Injectable()
export class PeopleService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async me(personId: string) {
    const [person] = await this.db
      .select({ id: people.id, name: people.name, email: people.email, locale: people.locale })
      .from(people)
      .where(eq(people.id, personId));
    if (!person) throw new NotFoundException("Person not found");
    return person;
  }

  /** The language of the account: the apps adopt it, and every message is written in it. */
  async setLocale(personId: string, locale: Locale) {
    return this.db.transaction(async (tx) => {
      const [person] = await tx
        .update(people)
        .set({ locale })
        .where(eq(people.id, personId))
        .returning({ locale: people.locale });
      if (!person) throw new NotFoundException("Person not found");
      await this.audit.record(tx, {
        organizationId: null,
        actor: { kind: "person", personId },
        action: "person.locale_set",
        subject: { type: "person", id: personId },
        metadata: { locale },
      });
      return person;
    });
  }
}

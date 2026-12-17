import { Inject, Injectable } from "@nestjs/common";
import type { Database } from "../db/client.ts";
import { DB } from "../core/tokens.ts";
import { organizations, roles } from "../db/schema/index.ts";
import { BASE_ROLES } from "./permissions.ts";

@Injectable()
export class OrganizationsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Creates an Organization together with its base Roles, atomically. */
  async create(input: { name: string; slug: string }) {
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
      return { organization: organization!, roles: created };
    });
  }
}

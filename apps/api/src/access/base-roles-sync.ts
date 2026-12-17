import { Inject, Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { roles } from "../db/schema/index.ts";
import { BASE_ROLES } from "./permissions.ts";

/**
 * Base roles are defined in code, so a new permission key reaches existing Organizations
 * when the API starts instead of needing a data migration per key. Custom roles are never touched.
 */
@Injectable()
export class BaseRolesSync implements OnApplicationBootstrap {
  constructor(@Inject(DB) private readonly db: Database) {}

  onApplicationBootstrap() {
    return this.sync();
  }

  async sync() {
    for (const role of BASE_ROLES) {
      await this.db
        .update(roles)
        .set({ permissions: [...role.permissions] })
        .where(and(eq(roles.isBase, true), eq(roles.name, role.name)));
    }
  }
}

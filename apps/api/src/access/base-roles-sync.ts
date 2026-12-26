import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import type { Database } from "../db/client.ts";
import { BASE_ROLES } from "./permissions.ts";

/**
 * Base roles are defined in code, so a new permission key reaches existing Organizations
 * when the API starts instead of needing a data migration per key. Custom roles are never touched.
 */
export class BaseRolesSync {
  constructor(private readonly db: Database = inject(DB)) {}

  onApplicationBootstrap() {
    return this.sync();
  }

  async sync() {
    for (const role of BASE_ROLES) {
      await this.db.roles.updateMany({
        where: { isBase: true, name: role.name },
        data: { permissions: [...role.permissions] },
      });
    }
  }
}

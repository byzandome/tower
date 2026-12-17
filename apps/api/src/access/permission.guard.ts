import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { and, eq } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { memberships, roles } from "../db/schema/index.ts";
import type { Permission } from "./permissions.ts";
import { PERMISSION_KEY } from "./require-permission.ts";

/** Every query is scoped by Organization (ADR 0003): permissions are looked up per Organization, never globally. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const request = context.switchToHttp().getRequest<{
      params: { organizationId?: string };
      session?: { user: { id: string } };
    }>();
    const personId = request.session?.user.id;
    const organizationId = request.params.organizationId;
    if (!personId || !organizationId) throw new ForbiddenException();

    const [row] = await this.db
      .select({ permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(
        and(eq(memberships.personId, personId), eq(memberships.organizationId, organizationId)),
      );
    if (!row?.permissions.includes(required)) throw new ForbiddenException();
    return true;
  }
}

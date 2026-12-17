import { SetMetadata } from "@nestjs/common";
import type { Permission } from "./permissions.js";

export const PERMISSION_KEY = Symbol("permission");

/** Requires the signed-in Person to hold this permission in the Organization named by the `:organizationId` route parameter. */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);

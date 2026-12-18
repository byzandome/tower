import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuditController } from "../audit/audit.controller.ts";
import { AuditService } from "../audit/audit.service.ts";
import { AccessRequestsController } from "./access-requests.controller.ts";
import { AccessRequestsService } from "./access-requests.service.ts";
import { BaseRolesSync } from "./base-roles-sync.ts";
import { InvitationsController } from "./invitations.controller.ts";
import { InvitationsService } from "./invitations.service.ts";
import { OrganizationsController } from "./organizations.controller.ts";
import { OrganizationsService } from "./organizations.service.ts";
import { RolesController } from "./roles.controller.ts";
import { RolesService } from "./roles.service.ts";
import { PermissionGuard } from "./permission.guard.ts";

@Module({
  controllers: [
    InvitationsController,
    AuditController,
    AccessRequestsController,
    RolesController,
    OrganizationsController,
  ],
  providers: [
    InvitationsService,
    AccessRequestsService,
    RolesService,
    OrganizationsService,
    AuditService,
    BaseRolesSync,
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
  exports: [InvitationsService, OrganizationsService, AuditService],
})
export class AccessModule {}

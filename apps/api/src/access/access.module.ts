import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { InvitationsController } from "./invitations.controller.js";
import { InvitationsService } from "./invitations.service.js";
import { OrganizationsService } from "./organizations.service.js";
import { PermissionGuard } from "./permission.guard.js";

@Module({
  controllers: [InvitationsController],
  providers: [
    InvitationsService,
    OrganizationsService,
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
  exports: [InvitationsService, OrganizationsService],
})
export class AccessModule {}

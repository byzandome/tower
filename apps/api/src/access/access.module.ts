import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { InvitationsController } from "./invitations.controller.ts";
import { InvitationsService } from "./invitations.service.ts";
import { OrganizationsService } from "./organizations.service.ts";
import { PermissionGuard } from "./permission.guard.ts";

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

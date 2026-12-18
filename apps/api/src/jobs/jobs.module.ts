import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module.ts";
import { ComplianceModule } from "../compliance/compliance.module.ts";
import { NotificationsModule } from "../notifications/notifications.module.ts";
import { JobsService } from "./jobs.service.ts";

@Module({
  imports: [CatalogModule, ComplianceModule, NotificationsModule],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}

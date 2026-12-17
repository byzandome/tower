import { Module } from "@nestjs/common";
import { AccessModule } from "../access/access.module.ts";
import { AuditService } from "../audit/audit.service.ts";
import { BuildingsController } from "./buildings.controller.ts";
import { BuildingsService } from "./buildings.service.ts";
import { ClientAccountsController } from "./client-accounts.controller.ts";
import { ClientAccountsService } from "./client-accounts.service.ts";

@Module({
  imports: [AccessModule],
  controllers: [BuildingsController, ClientAccountsController],
  providers: [BuildingsService, ClientAccountsService, AuditService],
})
export class StructureModule {}

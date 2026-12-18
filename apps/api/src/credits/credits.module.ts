import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { CreditsController } from "./credits.controller.ts";
import { CreditsService } from "./credits.service.ts";

@Module({
  controllers: [CreditsController],
  providers: [CreditsService, AuditService],
  exports: [CreditsService],
})
export class CreditsModule {}

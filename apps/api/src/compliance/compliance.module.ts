import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { PrivacyController } from "./privacy.controller.ts";
import { PrivacyService } from "./privacy.service.ts";

@Module({
  controllers: [PrivacyController],
  providers: [PrivacyService, AuditService],
})
export class ComplianceModule {}

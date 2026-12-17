import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { DataSubjectRequestsController } from "./data-subject-requests.controller.ts";
import { DataSubjectRequestsService } from "./data-subject-requests.service.ts";
import { PrivacyController } from "./privacy.controller.ts";
import { PrivacyService } from "./privacy.service.ts";

@Module({
  controllers: [PrivacyController, DataSubjectRequestsController],
  providers: [PrivacyService, DataSubjectRequestsService, AuditService],
})
export class ComplianceModule {}

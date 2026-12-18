import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { DataSubjectRequestsController } from "./data-subject-requests.controller.ts";
import { DataSubjectRequestsService } from "./data-subject-requests.service.ts";
import { RetentionController } from "./retention.controller.ts";
import { RetentionService } from "./retention.service.ts";
import { PrivacyController } from "./privacy.controller.ts";
import { PrivacyService } from "./privacy.service.ts";

@Module({
  controllers: [PrivacyController, DataSubjectRequestsController, RetentionController],
  providers: [PrivacyService, DataSubjectRequestsService, RetentionService, AuditService],
  exports: [RetentionService],
})
export class ComplianceModule {}

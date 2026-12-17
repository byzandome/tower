import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { BuildingsController } from "./buildings.controller.ts";
import { BuildingsService } from "./buildings.service.ts";

@Module({
  controllers: [BuildingsController],
  providers: [BuildingsService, AuditService],
})
export class StructureModule {}

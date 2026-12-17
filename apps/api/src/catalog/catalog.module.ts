import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { CatalogController } from "./catalog.controller.ts";
import { CatalogService } from "./catalog.service.ts";

@Module({
  controllers: [CatalogController],
  providers: [CatalogService, AuditService],
  exports: [CatalogService],
})
export class CatalogModule {}

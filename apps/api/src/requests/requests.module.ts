import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { CatalogModule } from "../catalog/catalog.module.ts";
import { CreditsModule } from "../credits/credits.module.ts";
import { RequestEvents } from "./request-events.ts";
import { RequestsController } from "./requests.controller.ts";
import { RequestsService } from "./requests.service.ts";

@Module({
  imports: [CatalogModule, CreditsModule],
  controllers: [RequestsController],
  providers: [RequestsService, RequestEvents, AuditService],
  exports: [RequestsService, RequestEvents],
})
export class RequestsModule {}

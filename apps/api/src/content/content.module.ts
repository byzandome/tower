import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { NotificationsModule } from "../notifications/notifications.module.ts";
import { NewsController } from "./news.controller.ts";
import { NewsService } from "./news.service.ts";

@Module({
  imports: [NotificationsModule],
  controllers: [NewsController],
  providers: [NewsService, AuditService],
})
export class ContentModule {}

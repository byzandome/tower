import { Module } from "@nestjs/common";
import { RequestsModule } from "../requests/requests.module.ts";
import { NotificationsController } from "./notifications.controller.ts";
import { NotificationsService } from "./notifications.service.ts";
import { RemindersService } from "./reminders.service.ts";
import { RequestNotifier } from "./request-notifier.ts";

@Module({
  imports: [RequestsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, RemindersService, RequestNotifier],
  exports: [NotificationsService, RemindersService],
})
export class NotificationsModule {}

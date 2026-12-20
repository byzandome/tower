import { Module } from "@nestjs/common";
import { RequestsModule } from "../requests/requests.module.ts";
import { NotificationsController } from "./notifications.controller.ts";
import { NotificationsService } from "./notifications.service.ts";
import { LoggingPushProvider, PUSH_PROVIDER } from "./push-provider.ts";
import { RemindersService } from "./reminders.service.ts";
import { RequestNotifier } from "./request-notifier.ts";

@Module({
  imports: [RequestsModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    RemindersService,
    RequestNotifier,
    { provide: PUSH_PROVIDER, useClass: LoggingPushProvider },
  ],
  exports: [NotificationsService, RemindersService],
})
export class NotificationsModule {}

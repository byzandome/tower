import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import type { Subscription } from "rxjs";
import { RequestEvents } from "../requests/request-events.ts";
import { NotificationsService } from "./notifications.service.ts";

/** Tells a Member when the Fulfillment Team moves their Request. */
@Injectable()
export class RequestNotifier implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RequestNotifier.name);
  private subscription?: Subscription;

  constructor(
    private readonly events: RequestEvents,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.subscription = this.events.all().subscribe((event) => {
      if (event.type !== "advanced") return;
      this.notifications
        .notify({
          organizationId: event.organizationId,
          personIds: [event.personId],
          kind: event.status === "delivered" ? "request.delivered" : "request.advanced",
          title: "Your request has an update",
          body: `It is now: ${event.state}`,
          data: { requestId: event.requestId, state: event.state },
        })
        .catch((error: unknown) => this.logger.error(`notify failed: ${String(error)}`));
    });
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }
}

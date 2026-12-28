import { inject } from "@needle-di/core";
import { Logger } from "../http/logger.ts";
import type { Subscription } from "rxjs";
import { RequestEvents } from "../requests/request-events.ts";
import { NotificationsService } from "./notifications.service.ts";

/** Tells a Member when the Fulfillment Team moves their Request. */
export class RequestNotifier {
  private readonly logger = new Logger(RequestNotifier.name);
  private subscription?: Subscription;

  constructor(
    private readonly events: RequestEvents = inject(RequestEvents),
    private readonly notifications: NotificationsService = inject(NotificationsService),
  ) {}

  onModuleInit() {
    this.subscription = this.events.all().subscribe((event) => {
      if (event.type !== "advanced") return;
      this.notifications
        .notify({
          organizationId: event.organizationId,
          personIds: [event.personId],
          kind: event.status === "delivered" ? "request.delivered" : "request.advanced",
          data: { requestId: event.requestId, state: event.state },
        })
        .catch((error: unknown) => this.logger.error(`notify failed: ${String(error)}`, error));
    });
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }
}

import { Injectable } from "@nestjs/common";
import { Observable, Subject } from "rxjs";

export interface RequestEvent {
  type: "created" | "advanced" | "cancelled";
  organizationId: string;
  serviceId: string;
  requestId: string;
  personId: string;
  /** The state the Request is in now, by name. */
  state: string;
  status: "open" | "delivered" | "cancelled";
}

/**
 * Tells whoever is listening that a Request changed: the live queue of a Fulfillment Team and
 * the notifications to the Member. It lives in this process; running several API instances needs
 * a shared bus (PostgreSQL LISTEN/NOTIFY is the planned one), and nothing else changes.
 */
@Injectable()
export class RequestEvents {
  private readonly subject = new Subject<RequestEvent>();

  publish(event: RequestEvent) {
    this.subject.next(event);
  }

  all(): Observable<RequestEvent> {
    return this.subject.asObservable();
  }
}

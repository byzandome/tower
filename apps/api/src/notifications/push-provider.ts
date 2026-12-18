import { Logger } from "@nestjs/common";

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface PushDevice {
  platform: "ios" | "android";
  token: string;
}

/**
 * How Tower reaches a phone (ADR 0010). The real adapters talk to APNs and FCM directly. `invalid`
 * tells Tower the token is dead so it stops using it.
 */
export interface PushProvider {
  send(device: PushDevice, message: PushMessage): Promise<"sent" | "invalid">;
}

export const PUSH_PROVIDER = Symbol("PUSH_PROVIDER");

/** Used until the APNs and FCM credentials exist: it only records that a push would go out. */
export class LoggingPushProvider implements PushProvider {
  private readonly logger = new Logger("Push");

  send(device: PushDevice, message: PushMessage) {
    this.logger.log(`push to ${device.platform}: ${message.title}`);
    return Promise.resolve("sent" as const);
  }
}

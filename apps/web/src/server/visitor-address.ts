import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage } from "node:http";

/**
 * Next.js does not show a handler the address of the connection, and keeps whatever
 * `X-Forwarded-For` a visitor sends. Without a trusted proxy in front, that header is replaced with
 * the real address as each request arrives, so nobody picks the one the API limits them by.
 */
export function pinVisitorAddress() {
  subscribe("http.server.request.start", (message) =>
    replaceForwardedFor((message as { request: IncomingMessage }).request),
  );
}

export function replaceForwardedFor(request: Pick<IncomingMessage, "headers" | "socket">) {
  request.headers["x-forwarded-for"] = request.socket.remoteAddress ?? "";
}

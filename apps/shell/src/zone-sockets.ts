import type { Server, WebSocketHandler } from "bun";
import type { Config } from "./config.ts";
import { zoneOf } from "./zones.ts";

export interface ZoneSocket {
  target: string;
  upstream?: WebSocket;
  /** What the browser said before the zone answered. */
  waiting: (string | Buffer<ArrayBuffer>)[];
}

/** Hot reload of `next dev`. Only for development: Tower itself uses no WebSockets. */
export function connectZone(config: Config, request: Request, server: Server<ZoneSocket>) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return false;
  const { pathname, search } = new URL(request.url);
  const zone = zoneOf(pathname, config);
  if (!zone) return false;
  const target = zone.replace(/^http/, "ws") + pathname + search;
  return server.upgrade(request, { data: { target, waiting: [] } });
}

export const zoneSockets: WebSocketHandler<ZoneSocket> = {
  open(socket) {
    const upstream = new WebSocket(socket.data.target);
    upstream.binaryType = "arraybuffer";
    socket.data.upstream = upstream;
    upstream.onopen = () => {
      for (const message of socket.data.waiting.splice(0)) upstream.send(message);
    };
    upstream.onmessage = ({ data }) => void socket.send(data as string | ArrayBuffer);
    upstream.onclose = () => socket.close();
    upstream.onerror = () => socket.close();
  },
  message({ data }, message) {
    if (data.upstream?.readyState === WebSocket.OPEN) data.upstream.send(message);
    else data.waiting.push(message);
  },
  close: ({ data }) => data.upstream?.close(),
};

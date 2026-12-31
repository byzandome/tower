import type { Server } from "bun";
import type { Config } from "./config.ts";
import { withSecurityHeaders } from "./http.ts";
import { logFailure } from "./log.ts";
import { Shell } from "./shell.ts";
import { connectZone, type ZoneSocket, zoneSockets } from "./zone-sockets.ts";
import { toZone, zoneOf } from "./zones.ts";

/** Everything Tower's web serves enters here (ADR 0020). */
export function serve(config: Config, options: { port: number; development?: boolean }) {
  const shell = new Shell(config);

  async function answer(request: Request, server: Server<ZoneSocket>): Promise<Response> {
    const { pathname } = new URL(request.url);
    const address = visitorAddress(config, request, server);
    if (/^\/api(\/|$)/.test(pathname)) {
      // Live streams stay quiet for as long as nothing happens.
      server.timeout(request, 0);
      return shell.api(request, address);
    }
    const route = `${request.method} ${pathname}`;
    // Next puts the admin zone's `basePath` in front of its `redirect()` to the sign-in.
    if (route === "GET /auth/login" || route === "GET /admin/auth/login")
      return shell.login(request);
    if (route === "GET /auth/callback") return shell.callback(request);
    if (route === "POST /auth/logout") return shell.logout(request);
    if (route === "GET /auth/health") return Response.json({ status: "ok" });
    const zone = zoneOf(pathname, config);
    return zone ? toZone(config, zone, request, address) : new Response(null, { status: 404 });
  }

  const server = Bun.serve<ZoneSocket>({
    port: options.port,
    idleTimeout: 60,
    maxRequestBodySize: 10 * 1024 * 1024,
    async fetch(request, server) {
      if (options.development && connectZone(config, request, server)) return undefined;
      return withSecurityHeaders(config, await answer(request, server));
    },
    websocket: zoneSockets,
    error(error) {
      logFailure("request failed", error);
      return new Response(null, { status: 500 });
    },
  });
  return {
    url: server.url,
    /** Lets the requests in progress finish. */
    async stop(force = false) {
      await server.stop(force);
      await shell.close();
    },
  };
}

function visitorAddress(config: Config, request: Request, server: Server<ZoneSocket>) {
  const forwarded = config.trustProxy && request.headers.get("x-forwarded-for");
  return (forwarded && forwarded.split(",")[0]!.trim()) || server.requestIP(request)?.address || "";
}

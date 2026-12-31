import type { Config } from "./config.ts";
import { failure, passOn } from "./http.ts";
import { logFailure } from "./log.ts";

/**
 * The app that serves a path, or undefined when the shell does. Each zone keeps its own files
 * under its own prefix: `/admin/_next` (basePath) and `/web-static/_next` (assetPrefix).
 */
export function zoneOf(pathname: string, config: Pick<Config, "adminUrl" | "webUrl">) {
  if (/^\/(auth|api)(\/|$)/.test(pathname)) return undefined;
  return /^\/admin(\/|$)/.test(pathname) ? config.adminUrl : config.webUrl;
}

/** The same request to a zone, and its answer as it comes: compressed and in pieces. */
export async function toZone(config: Config, zone: string, request: Request, address: string) {
  const { pathname, search } = new URL(request.url);
  const headers = passOn(request.headers, ["host"]);
  headers.set("x-forwarded-for", address);
  headers.set("x-forwarded-host", config.appUrl.host);
  headers.set("x-forwarded-proto", config.appUrl.protocol.slice(0, -1));
  let response: Response;
  try {
    response = await fetch(zone + pathname + search, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
      decompress: false,
      signal: request.signal,
    });
  } catch (error) {
    if (!request.signal.aborted) logFailure(`${zone} not available`, error);
    return failure(502, "Tower is not available. Try again later.");
  }
  const answer = passOn(response.headers, ["content-length"]);
  // A zone only knows its internal address; people must stay on this one.
  const location = answer.get("location");
  if (location?.startsWith(`${zone}/`))
    answer.set("location", config.appUrl.origin + location.slice(zone.length));
  return new Response(response.body, { status: response.status, headers: answer });
}

import type { Config } from "./config.ts";

export function readCookie(request: Request, name: string): string | undefined {
  for (const pair of (request.headers.get("cookie") ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

/** `__Host-` ties a cookie to this exact host over HTTPS. Plain HTTP exists only in development. */
export function cookieName(config: Config, name: "session" | "login") {
  return `${config.appUrl.protocol === "https:" ? "__Host-" : ""}tower_${name}`;
}

/**
 * Without `maxAge` the browser drops it when it closes. `Lax` lets the cookie travel on the way
 * back from Keycloak, and never on a request another site makes by itself.
 */
export function setCookie(
  config: Config,
  name: "session" | "login",
  value: string,
  maxAge?: number,
) {
  const secure = config.appUrl.protocol === "https:" ? "; Secure" : "";
  const age = maxAge === undefined ? "" : `; Max-Age=${maxAge}`;
  return `${cookieName(config, name)}=${value}; Path=/; HttpOnly; SameSite=Lax${secure}${age}`;
}

/** Cookies are sent by the browser on its own, so anything that changes data must come from our pages. */
export function fromOurPages(config: Config, request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return true;
  return request.headers.get("origin") === config.appUrl.origin;
}

/** Where to go after signing in: a path of this site, whatever the address says. */
export function safeReturnTo(config: Config, value: string | null | undefined) {
  if (!value?.startsWith("/")) return "/";
  // The parser also understands `//host` and `/\host`, which leave this site.
  const url = URL.canParse(value, config.appUrl) ? new URL(value, config.appUrl) : undefined;
  if (url?.origin !== config.appUrl.origin || /^\/(auth|api)(\/|$)/.test(url.pathname)) return "/";
  return url.pathname + url.search;
}

export function redirect(location: string | URL, cookies: string[] = [], status = 303) {
  const headers = new Headers({ location: String(location), "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status, headers });
}

/** The same shape the API uses, so clients handle one kind of error. */
export function failure(statusCode: number, message: string) {
  return Response.json(
    { statusCode, message },
    { status: statusCode, headers: { "cache-control": "no-store" } },
  );
}

const HOP_BY_HOP = ["connection", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade"];

/** The headers without those of the connection itself, nor the ones named. */
export function passOn(from: Headers, except: string[]) {
  const headers = new Headers(from);
  for (const name of [...HOP_BY_HOP, ...except]) headers.delete(name);
  return headers;
}

export function withSecurityHeaders(config: Config, response: Response) {
  const { headers } = response;
  headers.set(
    "content-security-policy",
    // Scripts are not restricted yet: that needs a nonce in every zone (ADR 0020).
    "base-uri 'self'; frame-ancestors 'none'; object-src 'none'; " +
      `form-action 'self' ${config.oidcIssuer.origin}`,
  );
  headers.set("referrer-policy", "same-origin");
  headers.set("x-content-type-options", "nosniff");
  if (config.appUrl.protocol === "https:")
    headers.set("strict-transport-security", "max-age=31536000");
  return response;
}

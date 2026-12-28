import { z } from "zod";
import type { Permission } from "../access/permissions.ts";
import type { AccessTokens, Identity } from "../auth/access-tokens.ts";
import type { Database } from "../db/client.ts";
import { clientAddress } from "./client-address.ts";
import type { RateLimiter } from "../rate-limit/rate-limiter.ts";
import { BadRequestException, ForbiddenException, HttpException } from "./errors.ts";
import { Logger } from "./logger.ts";

/** The Person behind the access token. */
export interface UserSession {
  user: { id: string };
}

export interface RateLimitRule {
  /** Names the counter, so two routes never share one. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** Count per value of this body field (an email, say) instead of per client address. */
  bodyKey?: string;
}

export interface RouteContext<P, Q, B> {
  params: P;
  query: Q;
  body: B;
  /** Present on every route that is not `anonymous`. */
  identity: Identity;
  /** Present on every route that is neither `anonymous` nor `identityOnly`. */
  session: UserSession;
  request: Request;
  ip: string;
  /** Sets a header on the response. */
  setHeader(name: string, value: string): void;
}

export interface RouteSpec<P extends z.ZodType, Q extends z.ZodType, B extends z.ZodType> {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Express-style path with `:param` segments, without the host. */
  path: string;
  summary?: string;
  /** Needs no access token. */
  anonymous?: boolean;
  /** Needs a valid access token, but not a Person: accepting an Invitation is what creates one. */
  identityOnly?: boolean;
  /** Requires this permission in the Organization named by `:organizationId` (ADR 0003). */
  permission?: Permission;
  /** Limits the route; several rules may apply and the first one exceeded answers 429. */
  rateLimit?: RateLimitRule[];
  /** Defaults to 201 for POST and 200 for everything else, as clients already expect. */
  status?: number;
  /** Headers added to every successful response. */
  headers?: Record<string, string>;
  params?: P;
  query?: Q;
  body?: B;
  /** Takes a file of these types instead of JSON: the handler reads it from `request`. */
  upload?: readonly string[];
  handler(ctx: RouteContext<z.output<P>, z.output<Q>, z.output<B>>): unknown;
}

/** A route with its types erased, as the router stores it. */
export interface Route {
  spec: RouteSpec<z.ZodType, z.ZodType, z.ZodType>;
}

/** Declares a route; the schemas type the handler and become the OpenAPI document. */
export function route<
  P extends z.ZodType = z.ZodUnknown,
  Q extends z.ZodType = z.ZodUnknown,
  B extends z.ZodType = z.ZodUnknown,
>(spec: RouteSpec<P, Q, B>): Route {
  return { spec: spec as unknown as Route["spec"] };
}

/** Who is acting, and in which Organization (ADR 0003): the first argument of most service methods. */
export const actor = (params: { organizationId: string }, session: UserSession) => ({
  organizationId: params.organizationId,
  actorId: session.user.id,
});

/** A strict object: unknown keys are rejected, as the previous validation did. */
export const strict = z.strictObject;

interface Compiled {
  route: Route;
  pattern: RegExp;
  names: string[];
}

function compile(route: Route): Compiled {
  const names: string[] = [];
  const source = route.spec.path.replace(/:(\w+)/g, (_, name: string) => {
    names.push(name);
    return "([^/]+)";
  });
  return { route, pattern: new RegExp(`^${source}/?$`), names };
}

export interface RouterDeps {
  tokens: AccessTokens;
  db: Database;
  limiter: RateLimiter;
  trustProxy: boolean;
  clientAddressSecret?: string;
}

const logger = new Logger("Http");
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });

function failure(error: unknown, headers: Record<string, string>) {
  if (error instanceof HttpException) return json(error.status, error.body, headers);
  if (error instanceof z.ZodError) {
    const message = error.issues.map((i) => `${i.path.join(".") || "request"} ${i.message}`);
    return json(400, { statusCode: 400, message, error: "Bad Request" }, headers);
  }
  logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error), error);
  return json(500, { statusCode: 500, message: "Internal server error" }, headers);
}

async function readBody(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "DELETE") return undefined;
  const text = await request.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequestException("Malformed JSON body");
  }
}

/** Builds the `fetch` handler that serves the routes. */
export function createFetch(routes: Route[], deps: RouterDeps) {
  const compiled = routes.map(compile);

  /** A Keycloak account alone gives no access: anyone can register one (ADR 0018). */
  async function sessionOf(subject: string): Promise<UserSession> {
    const person = await deps.db.orm.public.People.whereUnique({ keycloakSub: subject })
      .select("id")
      .first();
    if (!person) throw new ForbiddenException("This account does not belong to anyone in Tower");
    return { user: person };
  }

  async function permit(permission: Permission, personId: string, organizationId: string) {
    const row = await deps.db.orm.public.Memberships.where({ personId, organizationId })
      .include("role", (r) => r.select("permissions"))
      .first();
    if (!row?.role!.permissions.includes(permission)) throw new ForbiddenException();
  }

  async function limit(
    rules: RateLimitRule[],
    body: unknown,
    ip: string,
    headers: Record<string, string>,
  ) {
    for (const rule of rules) {
      const value = rule.bodyKey
        ? (() => {
            const raw = (body as Record<string, unknown> | undefined)?.[rule.bodyKey];
            return typeof raw === "string" ? raw.trim().toLowerCase() : "";
          })()
        : ip;
      if (!value) continue;
      let verdict;
      try {
        verdict = await deps.limiter.hit(
          `${rule.name}:${rule.bodyKey ?? "ip"}:${value}`,
          rule.limit,
          rule.windowSeconds,
        );
      } catch (error) {
        // A broken counter must not take the endpoint down with it.
        logger.error(`rate limiter failed: ${String(error)}`, error);
        continue;
      }
      if (!verdict.allowed) {
        headers["retry-after"] = String(verdict.retryAfter);
        throw new HttpException("Too many requests. Try again later.", 429);
      }
    }
  }

  return async function fetch(request: Request, socketIp = "127.0.0.1"): Promise<Response> {
    const url = new URL(request.url);
    const extra: Record<string, string> = {};
    try {
      let match: { entry: Compiled; values: RegExpExecArray } | undefined;
      let pathMatched = false;
      for (const entry of compiled) {
        const values = entry.pattern.exec(url.pathname);
        if (!values) continue;
        pathMatched = true;
        if (entry.route.spec.method === request.method) {
          match = { entry, values };
          break;
        }
      }
      if (!match) {
        return json(pathMatched ? 405 : 404, {
          statusCode: pathMatched ? 405 : 404,
          message: `Cannot ${request.method} ${url.pathname}`,
          error: pathMatched ? "Method Not Allowed" : "Not Found",
        });
      }
      const { spec } = match.entry.route;
      const ip = clientAddress(request.headers, socketIp, deps);

      const identity = spec.anonymous ? undefined : await deps.tokens.identify(request);
      const session =
        identity && !spec.identityOnly ? await sessionOf(identity.subject) : undefined;

      const rawParams = Object.fromEntries(
        match.entry.names.map((name, i) => [name, decodeURIComponent(match.values[i + 1]!)]),
      );
      const params = spec.params ? spec.params.parse(rawParams) : rawParams;

      if (spec.permission) {
        const organizationId = (params as { organizationId?: string }).organizationId;
        if (!session || !organizationId) throw new ForbiddenException();
        await permit(spec.permission, session.user.id, organizationId);
      }

      const rawBody = spec.upload ? undefined : await readBody(request);
      if (spec.rateLimit?.length) await limit(spec.rateLimit, rawBody, ip, extra);

      const query = spec.query ? spec.query.parse(Object.fromEntries(url.searchParams)) : undefined;
      const body = spec.body ? spec.body.parse(rawBody ?? {}) : undefined;

      const result = await spec.handler({
        params,
        query,
        body,
        identity: identity as Identity,
        session: session as UserSession,
        request,
        ip,
        setHeader: (name, value) => void (extra[name.toLowerCase()] = value),
      });

      const status = spec.status ?? (spec.method === "POST" ? 201 : 200);
      const headers = { ...spec.headers, ...extra };
      if (result instanceof Response) return result;
      if (result === undefined || result === null) return new Response(null, { status, headers });
      if (typeof result === "string") {
        return new Response(result, {
          status,
          headers: { "content-type": "text/plain; charset=utf-8", ...headers },
        });
      }
      return json(status, result, headers);
    } catch (error) {
      return failure(error, extra);
    }
  };
}

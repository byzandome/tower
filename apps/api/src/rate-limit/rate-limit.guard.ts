import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { RateLimiter } from "./rate-limiter.ts";

/** The parts of the Fastify request and reply the guard uses. */
interface Req {
  ip: string;
  body?: unknown;
}
interface Res {
  header(name: string, value: string): unknown;
}

/** A string field of the body, trimmed and lowercased; anything else counts as absent. */
function bodyValue(body: unknown, key: string) {
  const value = (body as Record<string, unknown> | undefined)?.[key];
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export interface RateLimitRule {
  /** Names the counter, so two routes never share one. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** Count per value of this body field (an email, say) instead of per client address. */
  bodyKey?: string;
}

const RULES = "rate-limit-rules";

/** Limits a route. Several rules may apply; the first one exceeded answers 429. */
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RULES, rules);

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext) {
    const rules = this.reflector.get<RateLimitRule[] | undefined>(RULES, context.getHandler());
    if (!rules?.length) return true;
    const http = context.switchToHttp();
    const request = http.getRequest<Req>();
    for (const rule of rules) {
      const who = rule.bodyKey ? bodyValue(request.body, rule.bodyKey) : request.ip;
      if (!who) continue;
      let verdict;
      try {
        verdict = await this.limiter.hit(
          `${rule.name}:${rule.bodyKey ?? "ip"}:${who}`,
          rule.limit,
          rule.windowSeconds,
        );
      } catch (error) {
        // A broken counter must not take the endpoint down with it.
        this.logger.error(`rate limiter failed: ${String(error)}`);
        continue;
      }
      if (!verdict.allowed) {
        http.getResponse<Res>().header("retry-after", String(verdict.retryAfter));
        throw new HttpException("Too many requests. Try again later.", 429);
      }
    }
    return true;
  }
}

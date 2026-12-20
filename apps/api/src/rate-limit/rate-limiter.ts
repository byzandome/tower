import { Inject, Injectable } from "@nestjs/common";
import { lt, sql } from "drizzle-orm";
import { DB } from "../core/tokens.ts";
import type { Database } from "../db/client.ts";
import { rateLimitBuckets } from "../db/schema/index.ts";

export interface Verdict {
  allowed: boolean;
  /** Seconds until the window ends, for `Retry-After`. */
  retryAfter: number;
}

/**
 * A fixed-window counter kept in PostgreSQL, so every API instance counts together and there is
 * no Redis (ADR 0005). One atomic upsert per hit.
 */
@Injectable()
export class RateLimiter {
  constructor(@Inject(DB) private readonly db: Database) {}

  async hit(key: string, limit: number, windowSeconds: number, now = new Date()): Promise<Verdict> {
    const windowMs = windowSeconds * 1000;
    const start = Math.floor(now.getTime() / windowMs) * windowMs;
    const [row] = await this.db
      .insert(rateLimitBuckets)
      .values({ key, windowStart: new Date(start), hits: 1 })
      .onConflictDoUpdate({
        target: [rateLimitBuckets.key, rateLimitBuckets.windowStart],
        set: { hits: sql`${rateLimitBuckets.hits} + 1` },
      })
      .returning({ hits: rateLimitBuckets.hits });
    return {
      allowed: row!.hits <= limit,
      retryAfter: Math.max(1, Math.ceil((start + windowMs - now.getTime()) / 1000)),
    };
  }

  /** Removes windows that are over. The longest window is a day, so a day is enough. */
  async purge(now = new Date()) {
    const gone = await this.db
      .delete(rateLimitBuckets)
      .where(lt(rateLimitBuckets.windowStart, new Date(now.getTime() - 86_400_000)))
      .returning({ key: rateLimitBuckets.key });
    return gone.length;
  }
}

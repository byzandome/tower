import { inject } from "@needle-di/core";
import { DB } from "../di.ts";
import type { Database } from "../db/client.ts";

export interface Verdict {
  allowed: boolean;
  /** Seconds until the window ends, for `Retry-After`. */
  retryAfter: number;
}

/**
 * A fixed-window counter kept in PostgreSQL, so every API instance counts together and there is
 * no Redis (ADR 0005). One atomic upsert per hit.
 */
export class RateLimiter {
  constructor(private readonly db: Database = inject(DB)) {}

  async hit(key: string, limit: number, windowSeconds: number, now = new Date()): Promise<Verdict> {
    const windowMs = windowSeconds * 1000;
    const start = Math.floor(now.getTime() / windowMs) * windowMs;
    // One atomic upsert, so concurrent hits across instances never lose a count.
    const [row] = await this.db.$queryRaw<{ hits: number }[]>`
      INSERT INTO rate_limit_buckets (key, window_start, hits)
      VALUES (${key}, ${new Date(start)}, 1)
      ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limit_buckets.hits + 1
      RETURNING hits`;
    return {
      allowed: row!.hits <= limit,
      retryAfter: Math.max(1, Math.ceil((start + windowMs - now.getTime()) / 1000)),
    };
  }

  /** Removes windows that are over. The longest window is a day, so a day is enough. */
  async purge(now = new Date()) {
    const gone = await this.db.rateLimitBuckets.deleteMany({
      where: { windowStart: { lt: new Date(now.getTime() - 86_400_000) } },
    });
    return gone.count;
  }
}

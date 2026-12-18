import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { CatalogService } from "../catalog/catalog.service.ts";
import type { Env } from "../config/env.ts";
import { RetentionService } from "../compliance/retention.service.ts";
import { ENV } from "../core/tokens.ts";
import { RateLimiter } from "../rate-limit/rate-limiter.ts";
import { RemindersService } from "../notifications/reminders.service.ts";

const EVERY_MINUTE = 60_000;

/**
 * The periodic work: reminders, the daily stock reset and the retention purge. Each job is idempotent (it claims what
 * it does with a conditional update), so any number of instances can run it. This is a plain
 * timer on purpose: it moves to pg-boss, which ADR 0005 names, if jobs ever need retries or
 * schedules of their own.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly reminders: RemindersService,
    private readonly catalog: CatalogService,
    private readonly retention: RetentionService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  onApplicationBootstrap() {
    if (!this.env.jobsEnabled) return;
    this.timer = setInterval(() => void this.runOnce(), EVERY_MINUTE);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** One round of every job. A failing job is logged and does not stop the others. */
  async runOnce(now = new Date()) {
    const jobs: [string, () => Promise<unknown>][] = [
      ["reminders", () => this.reminders.sendDue(now)],
      ["stock reset", () => this.catalog.resetDueStock(now)],
      ["retention", () => this.retention.runDue(now)],
      ["rate limit cleanup", () => this.rateLimiter.purge(now)],
    ];
    for (const [name, job] of jobs) {
      try {
        await job();
      } catch (error) {
        this.logger.error(`${name} failed: ${String(error)}`);
      }
    }
  }
}

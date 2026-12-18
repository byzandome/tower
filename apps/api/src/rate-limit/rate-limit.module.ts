import { Global, Module } from "@nestjs/common";
import { RateLimitGuard } from "./rate-limit.guard.ts";
import { RateLimiter } from "./rate-limiter.ts";

@Global()
@Module({ providers: [RateLimiter, RateLimitGuard], exports: [RateLimiter, RateLimitGuard] })
export class RateLimitModule {}

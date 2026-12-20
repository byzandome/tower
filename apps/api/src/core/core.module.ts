import {
  type DynamicModule,
  Global,
  Inject,
  Injectable,
  Module,
  type OnModuleDestroy,
} from "@nestjs/common";
import type pg from "pg";
import type { Env } from "../config/env.ts";
import type { Database } from "../db/client.ts";
import type { Mailer } from "../mail/mailer.ts";
import { Messages } from "../messages/messages.ts";
import { PUSH_PROVIDER, type PushProvider } from "../notifications/push-provider.ts";
import { DB, ENV, MAILER } from "./tokens.ts";

const POOL = Symbol("POOL");

@Injectable()
class PoolCloser implements OnModuleDestroy {
  constructor(@Inject(POOL) private readonly pool: pg.Pool) {}

  onModuleDestroy() {
    return this.pool.end();
  }
}

/** Shared infrastructure every feature module injects: database, mailer, messages and validated environment. */
@Global()
@Module({})
export class CoreModule {
  static forRoot(parts: {
    db: Database;
    pool: pg.Pool;
    mailer: Mailer;
    messages: Messages;
    push: PushProvider;
    env: Env;
  }): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: DB, useValue: parts.db },
        { provide: MAILER, useValue: parts.mailer },
        { provide: ENV, useValue: parts.env },
        { provide: Messages, useValue: parts.messages },
        { provide: PUSH_PROVIDER, useValue: parts.push },
        { provide: POOL, useValue: parts.pool },
        PoolCloser,
      ],
      exports: [DB, MAILER, ENV, Messages, PUSH_PROVIDER],
    };
  }
}

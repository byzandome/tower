import {
  type DynamicModule,
  Inject,
  Injectable,
  Module,
  type OnModuleDestroy,
} from "@nestjs/common";
import { AuthModule } from "@thallesp/nestjs-better-auth";
import type pg from "pg";
import { createAuth } from "./auth/auth.js";
import type { Env } from "./config/env.js";
import { createDb } from "./db/client.js";
import { HealthController } from "./health/health.controller.js";
import { MeController } from "./people/me.controller.js";
import { createSmtpMailer, type Mailer } from "./mail/mailer.js";

const PG_POOL = Symbol("PG_POOL");

@Injectable()
class PoolCloser implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  onModuleDestroy() {
    return this.pool.end();
  }
}

export interface AppOptions {
  env: Env;
  /** Defaults to SMTP; tests inject a recorder. */
  mailer?: Mailer;
}

@Module({})
export class AppModule {
  static forRoot({ env, mailer }: AppOptions): DynamicModule {
    const { db, pool } = createDb(env.databaseUrl);
    const auth = createAuth({
      db,
      mailer: mailer ?? createSmtpMailer(env.smtpUrl, env.mailFrom),
      baseURL: env.publicUrl,
      secret: env.authSecret,
      trustedOrigins: env.webOrigins,
      passkeyRpId: env.passkeyRpId,
    });
    return {
      module: AppModule,
      imports: [AuthModule.forRoot({ auth })],
      controllers: [HealthController, MeController],
      providers: [{ provide: PG_POOL, useValue: pool }, PoolCloser],
    };
  }
}

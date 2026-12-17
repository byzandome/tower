import { type DynamicModule, Module } from "@nestjs/common";
import { AuthModule } from "@thallesp/nestjs-better-auth";
import { AccessModule } from "./access/access.module.js";
import { createAuth } from "./auth/auth.js";
import type { Env } from "./config/env.js";
import { CoreModule } from "./core/core.module.js";
import { createDb } from "./db/client.js";
import { HealthController } from "./health/health.controller.js";
import { createMailer, type Mailer } from "./mail/mailer.js";
import { MeController } from "./people/me.controller.js";

export interface AppOptions {
  env: Env;
  /** Defaults to SMTP; tests inject a recorder. */
  mailer?: Mailer;
}

@Module({})
export class AppModule {
  static forRoot({ env, mailer }: AppOptions): DynamicModule {
    const { db, pool } = createDb(env.databaseUrl);
    const resolvedMailer = mailer ?? createMailer(env);
    const auth = createAuth({
      db,
      mailer: resolvedMailer,
      baseURL: env.publicUrl,
      secret: env.authSecret,
      trustedOrigins: env.webOrigins,
      passkeyRpId: env.passkeyRpId,
    });
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot({ db, pool, mailer: resolvedMailer, env }),
        AuthModule.forRoot({ auth }),
        AccessModule,
      ],
      controllers: [HealthController, MeController],
    };
  }
}

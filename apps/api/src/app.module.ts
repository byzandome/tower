import { type DynamicModule, Module } from "@nestjs/common";
import { AuthModule } from "@thallesp/nestjs-better-auth";
import { AccessModule } from "./access/access.module.ts";
import { createAuth } from "./auth/auth.ts";
import type { Env } from "./config/env.ts";
import { CoreModule } from "./core/core.module.ts";
import { createDb } from "./db/client.ts";
import { HealthController } from "./health/health.controller.ts";
import { Messages } from "./messages/messages.ts";
import { LoggingPushProvider } from "./notifications/push-provider.ts";
import { createMailer, type Mailer } from "./mail/mailer.ts";
import { BookingModule } from "./booking/booking.module.ts";
import { CreditsModule } from "./credits/credits.module.ts";
import { RequestsModule } from "./requests/requests.module.ts";
import { ContentModule } from "./content/content.module.ts";
import { JobsModule } from "./jobs/jobs.module.ts";
import { NotificationsModule } from "./notifications/notifications.module.ts";
import { ReportsModule } from "./reports/reports.module.ts";
import { RateLimitModule } from "./rate-limit/rate-limit.module.ts";
import { CatalogModule } from "./catalog/catalog.module.ts";
import { ComplianceModule } from "./compliance/compliance.module.ts";
import { StructureModule } from "./structure/structure.module.ts";
import { AuditService } from "./audit/audit.service.ts";
import { PeopleService } from "./people/people.service.ts";
import { MeController } from "./people/me.controller.ts";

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
    const push = new LoggingPushProvider();
    const messages = new Messages(db, resolvedMailer, push);
    const auth = createAuth({
      db,
      messages,
      baseURL: env.publicUrl,
      secret: env.authSecret,
      trustedOrigins: env.webOrigins,
      passkeyRpId: env.passkeyRpId,
    });
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot({ db, pool, mailer: resolvedMailer, messages, push, env }),
        AuthModule.forRoot({ auth }),
        RateLimitModule,
        AccessModule,
        StructureModule,
        ComplianceModule,
        CatalogModule,
        BookingModule,
        CreditsModule,
        RequestsModule,
        NotificationsModule,
        ContentModule,
        ReportsModule,
        JobsModule,
      ],
      controllers: [HealthController, MeController],
      providers: [PeopleService, AuditService],
    };
  }
}

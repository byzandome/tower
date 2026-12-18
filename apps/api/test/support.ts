import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { createApp } from "../src/app.ts";
import type { Env } from "../src/config/env.ts";
import { createDb, runMigrations } from "../src/db/client.ts";
import type { Mailer } from "../src/mail/mailer.ts";

export interface TestApp {
  app: NestFastifyApplication;
  mails: Parameters<Mailer["send"]>[0][];
  databaseUrl: string;
  stop(): Promise<void>;
}

/** Boots the API against a throwaway Postgres with migrations applied; mail is recorded, not sent. */
export async function startTestApp(): Promise<TestApp> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(
    "postgres:17",
  ).start();
  const databaseUrl = container.getConnectionUri();
  const migrator = createDb(databaseUrl);
  await runMigrations(migrator.db, fileURLToPath(new URL("../drizzle", import.meta.url)));
  await migrator.pool.end();

  const mails: TestApp["mails"] = [];
  const env: Env = {
    port: 0,
    databaseUrl,
    authSecret: "test-secret-test-secret-test-secret-0000",
    publicUrl: "http://localhost:3000",
    appUrl: "http://localhost:3002",
    webOrigins: ["http://localhost:3001"],
    smtpUrl: "smtp://unused",
    mailFrom: "Tower <no-reply@tower.test>",
    passkeyRpId: "localhost",
    jobsEnabled: false,
    trustProxy: false,
  };
  const app = await createApp({ env, mailer: { send: async (m) => void mails.push(m) } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return {
    app,
    mails,
    databaseUrl,
    stop: async () => {
      await app.close();
      await container.stop();
    },
  };
}

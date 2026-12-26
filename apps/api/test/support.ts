import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { type App, createApp } from "../src/app.ts";
import type { Env } from "../src/config/env.ts";
import { runMigrations } from "../src/db/migrations.ts";
import type { Mailer } from "../src/mail/mailer.ts";
import { type Issuer, startIssuer } from "./issuer.ts";

export interface TestApp {
  app: App;
  mails: Parameters<Mailer["send"]>[0][];
  databaseUrl: string;
  issuer: Issuer;
  stop(): Promise<void>;
}

/** Boots the API against a throwaway Postgres with migrations applied; mail is recorded, not sent. */
export async function startTestApp(): Promise<TestApp> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(
    "postgres:17",
  ).start();
  const databaseUrl = container.getConnectionUri();
  await runMigrations(databaseUrl, fileURLToPath(new URL("../prisma/migrations", import.meta.url)));

  const issuer = await startIssuer();
  const mails: TestApp["mails"] = [];
  const env: Env = {
    port: 0,
    databaseUrl,
    accessPassSecret: "test-secret-test-secret-test-secret-0000",
    oidcIssuer: issuer.url,
    oidcAudience: "tower-api",
    oidcJwksUri: `${issuer.url}/protocol/openid-connect/certs`,
    keycloakAdmin: issuer.admin,
    appUrl: "http://localhost:3002",
    smtpUrl: "smtp://unused",
    mailFrom: "Tower <no-reply@tower.test>",
    jobsEnabled: false,
    trustProxy: false,
  };
  const app = createApp({ env, mailer: { send: async (m) => void mails.push(m) } });
  await app.init();
  return {
    app,
    mails,
    databaseUrl,
    issuer,
    stop: async () => {
      await app.close();
      await issuer.stop();
      await container.stop();
    },
  };
}

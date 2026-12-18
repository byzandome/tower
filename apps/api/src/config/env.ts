/** Reads the environment once; fails at start-up on anything missing instead of at first use. */
export interface Env {
  port: number;
  databaseUrl: string;
  authSecret: string;
  publicUrl: string;
  /** Where Persons open links from emails (the admin app). */
  appUrl: string;
  webOrigins: string[];
  /** Set locally (Mailpit). */
  smtpUrl?: string;
  /** Set in production; takes precedence over SMTP. */
  resendApiKey?: string;
  mailFrom: string;
  passkeyRpId: string;
  /** Runs the periodic jobs (reminders, stock reset, retention). Turn off on instances that only serve requests. */
  jobsEnabled: boolean;
  /** Trust `X-Forwarded-For`. Turn on only behind a proxy that sets it, or clients can pick their own address. */
  trustProxy: boolean;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const required = (name: string): string => {
    const value = source[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  const authSecret = required("AUTH_SECRET");
  if (authSecret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  if (!source.SMTP_URL && !source.RESEND_API_KEY)
    throw new Error("SMTP_URL or RESEND_API_KEY is required");
  return {
    port: Number(source.PORT ?? 3000),
    databaseUrl: required("DATABASE_URL"),
    authSecret,
    publicUrl: source.PUBLIC_URL ?? "http://localhost:3000",
    appUrl: source.APP_URL ?? "http://localhost:3002",
    webOrigins: (source.WEB_ORIGINS ?? "http://localhost:3001,http://localhost:3002").split(","),
    smtpUrl: source.SMTP_URL,
    resendApiKey: source.RESEND_API_KEY,
    mailFrom: source.MAIL_FROM ?? "Tower <no-reply@tower.localhost>",
    passkeyRpId: source.PASSKEY_RP_ID ?? "localhost",
    jobsEnabled: source.JOBS_ENABLED !== "false",
    trustProxy: source.TRUST_PROXY === "true",
  };
}

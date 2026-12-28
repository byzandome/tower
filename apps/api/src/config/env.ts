import { ingestDsn } from "../observability/error-tracking.ts";

/** Reads the environment once; fails at start-up on anything missing instead of at first use. */
export interface Env {
  port: number;
  databaseUrl: string;
  /** Signs the Access Passes that reception scans. */
  accessPassSecret: string;
  /** The Keycloak realm, exactly as its tokens name it: `https://<host>/realms/<realm>`. */
  oidcIssuer: string;
  /** What an access token must be meant for. */
  oidcAudience: string;
  /** Where the realm's public keys are read. */
  oidcJwksUri: string;
  /** Deletes the Keycloak account when a Person is erased; without it an erasure fails. */
  keycloakAdmin?: { clientId: string; clientSecret: string };
  /** Where Persons open links from emails (the shell). */
  appUrl: string;
  /** Set locally (Mailpit). */
  smtpUrl?: string;
  /** Set in production; takes precedence over SMTP. */
  resendApiKey?: string;
  mailFrom: string;
  /** Runs the periodic jobs (reminders, stock reset, retention). Turn off on instances that only serve requests. */
  jobsEnabled: boolean;
  /** Trust `X-Forwarded-For`. Turn on only behind a proxy that sets it, or clients can pick their own address. */
  trustProxy: boolean;
  /** Shared with the shell, which signs the address of its visitor with it. */
  clientAddressSecret?: string;
  /** Where errors are sent (Temps sets `SENTRY_DSN` in its containers); without it they are only logged. */
  sentryDsn?: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const required = (name: string): string => {
    const value = source[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  const accessPassSecret = required("ACCESS_PASS_SECRET");
  if (accessPassSecret.length < 32)
    throw new Error("ACCESS_PASS_SECRET must be at least 32 characters");
  const clientAddressSecret = source.CLIENT_ADDRESS_SECRET || undefined;
  if (clientAddressSecret && clientAddressSecret.length < 32)
    throw new Error("CLIENT_ADDRESS_SECRET must be at least 32 characters");
  const oidcIssuer = required("OIDC_ISSUER");
  const clientId = source.KEYCLOAK_ADMIN_CLIENT_ID;
  const clientSecret = source.KEYCLOAK_ADMIN_CLIENT_SECRET;
  if (Boolean(clientId) !== Boolean(clientSecret))
    throw new Error("KEYCLOAK_ADMIN_CLIENT_ID and KEYCLOAK_ADMIN_CLIENT_SECRET go together");
  if (!source.SMTP_URL && !source.RESEND_API_KEY)
    throw new Error("SMTP_URL or RESEND_API_KEY is required");
  return {
    port: Number(source.PORT ?? 3000),
    databaseUrl: required("DATABASE_URL"),
    accessPassSecret,
    oidcIssuer,
    oidcAudience: source.OIDC_AUDIENCE ?? "tower-api",
    oidcJwksUri: source.OIDC_JWKS_URI ?? `${oidcIssuer}/protocol/openid-connect/certs`,
    keycloakAdmin: clientId && clientSecret ? { clientId, clientSecret } : undefined,
    appUrl: source.APP_URL ?? "http://localhost:3001",
    smtpUrl: source.SMTP_URL,
    resendApiKey: source.RESEND_API_KEY,
    mailFrom: source.MAIL_FROM ?? "Tower <no-reply@tower.localhost>",
    jobsEnabled: source.JOBS_ENABLED !== "false",
    trustProxy: source.TRUST_PROXY === "true",
    clientAddressSecret,
    sentryDsn: source.SENTRY_DSN
      ? ingestDsn(source.SENTRY_DSN, source.SENTRY_INGEST_HOST)
      : undefined,
  };
}

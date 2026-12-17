/** Reads the environment once; fails at start-up on anything missing instead of at first use. */
export interface Env {
  port: number;
  databaseUrl: string;
  authSecret: string;
  publicUrl: string;
  webOrigins: string[];
  smtpUrl: string;
  mailFrom: string;
  passkeyRpId: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const required = (name: string): string => {
    const value = source[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  const authSecret = required("AUTH_SECRET");
  if (authSecret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return {
    port: Number(source.PORT ?? 3000),
    databaseUrl: required("DATABASE_URL"),
    authSecret,
    publicUrl: source.PUBLIC_URL ?? "http://localhost:3000",
    webOrigins: (source.WEB_ORIGINS ?? "http://localhost:3001,http://localhost:3002").split(","),
    smtpUrl: required("SMTP_URL"),
    mailFrom: source.MAIL_FROM ?? "Tower <no-reply@tower.localhost>",
    passkeyRpId: source.PASSKEY_RP_ID ?? "localhost",
  };
}

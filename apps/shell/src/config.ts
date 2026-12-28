/** Read once; fails at start-up on anything missing instead of at first use. */
export interface Config {
  /** The address people see. Every cookie, redirect and origin check depends on it. */
  appUrl: URL;
  /** Internal addresses of the other services, without a trailing slash. */
  apiUrl: string;
  webUrl: string;
  adminUrl: string;
  databaseUrl: string;
  oidcIssuer: URL;
  clientId: string;
  clientSecret: string;
  /** Believe `X-Forwarded-For`. Only behind a proxy that sets it, or clients can pick their address. */
  trustProxy: boolean;
  /** Shared with the API: signs the address of the visitor, for a proxy between them. */
  clientAddressSecret?: string;
}

export function loadConfig(source: Record<string, string | undefined>): Config {
  const required = (name: string) => {
    const value = source[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  const service = (name: string) => {
    const url = new URL(required(name));
    return url.origin + url.pathname.replace(/\/$/, "");
  };
  const clientAddressSecret = source.CLIENT_ADDRESS_SECRET || undefined;
  if (clientAddressSecret && clientAddressSecret.length < 32)
    throw new Error("CLIENT_ADDRESS_SECRET must be at least 32 characters");
  return {
    appUrl: new URL(required("APP_URL")),
    apiUrl: service("API_URL"),
    webUrl: service("WEB_URL"),
    adminUrl: service("ADMIN_URL"),
    databaseUrl: required("DATABASE_URL"),
    oidcIssuer: new URL(required("OIDC_ISSUER")),
    clientId: source.SHELL_CLIENT_ID ?? "tower-shell",
    clientSecret: required("SHELL_CLIENT_SECRET"),
    trustProxy: source.TRUST_PROXY === "true",
    clientAddressSecret,
  };
}

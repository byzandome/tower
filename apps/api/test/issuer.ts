import { randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

export interface TokenOptions {
  email: string;
  name?: string;
  subject?: string;
  emailVerified?: boolean;
  issuer?: string;
  audience?: string;
  /** Seconds from now; negative for a token that already expired. */
  expiresIn?: number;
  /** Signs with a key the realm does not publish. */
  forged?: boolean;
  sessionId?: string;
}

/** A stand-in for Tower's Keycloak realm: it publishes keys, signs access tokens and deletes accounts. */
export async function startIssuer() {
  const [real, other] = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]);
  const jwk = { ...(await exportJWK(real.publicKey)), kid: "test", alg: "RS256", use: "sig" };
  const admin = { clientId: "tower-api-admin", clientSecret: "admin-secret" };
  const subjects = new Map<string, string>();
  const deleted: string[] = [];
  const state = { failDeletes: false };
  const credentials = new Map<string, object[]>();
  const sessions = new Map<string, { id: string; start: number; lastAccess: number }[]>();

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/realms/tower/protocol/openid-connect/certs")
        return Response.json({ keys: [jwk] });
      if (pathname === "/realms/tower/protocol/openid-connect/token") {
        const form = new URLSearchParams(await request.text());
        const known =
          form.get("grant_type") === "client_credentials" &&
          form.get("client_id") === admin.clientId &&
          form.get("client_secret") === admin.clientSecret;
        return known
          ? Response.json({ access_token: "admin-token" })
          : new Response(null, { status: 401 });
      }
      const authorized = request.headers.get("authorization") === "Bearer admin-token";
      const read = /^\/admin\/realms\/tower\/users\/([^/]+)\/(credentials|sessions)$/.exec(
        pathname,
      );
      if (read && authorized)
        return Response.json((read[2] === "sessions" ? sessions : credentials).get(read[1]!) ?? []);
      const session = /^\/admin\/realms\/tower\/sessions\/([^/]+)$/.exec(pathname)?.[1];
      if (session && request.method === "DELETE" && authorized) {
        for (const [subject, own] of sessions)
          sessions.set(
            subject,
            own.filter((s) => s.id !== session),
          );
        return new Response(null, { status: 204 });
      }
      const user = /^\/admin\/realms\/tower\/users\/([^/]+)$/.exec(pathname)?.[1];
      if (user && request.method === "DELETE") {
        if (request.headers.get("authorization") !== "Bearer admin-token")
          return new Response(null, { status: 401 });
        if (state.failDeletes) return new Response(null, { status: 503 });
        if (deleted.includes(user)) return new Response(null, { status: 404 });
        deleted.push(user);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    },
  });
  const url = `http://localhost:${server.port}/realms/tower`;

  /** The same email always gets the same account. */
  const subjectOf = (email: string) => {
    const key = email.toLowerCase();
    const subject = subjects.get(key) ?? randomUUID();
    subjects.set(key, subject);
    return subject;
  };

  return {
    url,
    admin,
    deleted,
    state,
    credentials,
    sessions,
    subjectOf,
    token: (options: TokenOptions) =>
      new SignJWT({
        email: options.email,
        email_verified: options.emailVerified ?? true,
        name: options.name ?? options.email.split("@")[0],
        sid: options.sessionId,
      })
        .setProtectedHeader({ alg: "RS256", kid: "test" })
        .setSubject(options.subject ?? subjectOf(options.email))
        .setIssuer(options.issuer ?? url)
        .setAudience(options.audience ?? "tower-api")
        .setIssuedAt()
        .setExpirationTime(Math.floor(Date.now() / 1000) + (options.expiresIn ?? 3600))
        .sign(options.forged ? other.privateKey : real.privateKey),
    stop: () => server.stop(true),
  };
}

export type Issuer = Awaited<ReturnType<typeof startIssuer>>;

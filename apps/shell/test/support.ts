import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

/** A stand-in for the realm: it signs people in and accepts each refresh token once. */
export async function startIssuer(redirectUri: string) {
  const keys = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "test", alg: "RS256", use: "sig" };
  const codes = new Map<string, URLSearchParams>();
  const refreshTokens = new Set<string>();
  const state = { accessSeconds: 300, renewals: 0, down: false };

  const server = Bun.serve({
    port: 0,
    async fetch(request): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (state.down) return new Response(null, { status: 503 });
      if (pathname.endsWith("/.well-known/openid-configuration"))
        return Response.json({
          issuer: url,
          authorization_endpoint: `${url}/auth`,
          token_endpoint: `${url}/token`,
          jwks_uri: `${url}/certs`,
          end_session_endpoint: `${url}/logout`,
        });
      if (pathname.endsWith("/certs")) return Response.json({ keys: [jwk] });
      if (!pathname.endsWith("/token")) return new Response(null, { status: 404 });

      const form = new URLSearchParams(await request.text());
      if (form.get("client_secret") !== "shell-secret")
        return Response.json({ error: "invalid_client" }, { status: 401 });
      let nonce: string | undefined;
      if (form.get("grant_type") === "refresh_token") {
        // Slow enough for simultaneous requests to meet.
        await Bun.sleep(50);
        if (!refreshTokens.delete(form.get("refresh_token") ?? ""))
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        state.renewals += 1;
      } else {
        const asked = codes.get(form.get("code") ?? "");
        const challenge = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        if (asked?.get("code_challenge") !== challenge || form.get("redirect_uri") !== redirectUri)
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        codes.delete(form.get("code")!);
        nonce = asked.get("nonce") ?? undefined;
      }
      const refresh = randomUUID();
      refreshTokens.add(refresh);
      return Response.json({
        token_type: "Bearer",
        access_token: `access-${randomUUID()}`,
        expires_in: state.accessSeconds,
        refresh_token: refresh,
        refresh_expires_in: 1800,
        id_token: await new SignJWT(nonce ? { nonce } : {})
          .setProtectedHeader({ alg: "RS256", kid: "test" })
          .setSubject("ana")
          .setIssuer(url)
          .setAudience("tower-shell")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(keys.privateKey),
      });
    },
  });
  const url: string = `http://localhost:${server.port}/realms/tower`;

  return {
    url,
    state,
    /** What Keycloak does once the person has signed in: a code for that request. */
    approve(location: string) {
      const asked = new URL(location).searchParams;
      const code = randomUUID();
      codes.set(code, asked);
      return `?${new URLSearchParams({ code, state: asked.get("state")!, iss: url })}`;
    },
    signOutEverywhere: () => refreshTokens.clear(),
    stop: () => server.stop(true),
  };
}

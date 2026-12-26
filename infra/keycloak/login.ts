// Signs in through the browser and prints an access token, while no web app exists.
//   mise run dev:login
// Another server: OIDC_ISSUER=https://<host>/realms/<realm> mise run dev:login
const issuer = process.env.OIDC_ISSUER ?? "http://localhost:8080/realms/tower";
const redirectUri = "http://localhost:8765/callback"; // Registered in `web_redirect_uris`.
const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

const verifier = random();
const state = random();
const challenge = base64url(
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
);
const { promise, resolve } = Promise.withResolvers<URLSearchParams>();
const server = Bun.serve({
  hostname: "localhost",
  port: 8765,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/callback" || url.searchParams.get("state") !== state)
      return new Response("Not found", { status: 404 });
    resolve(url.searchParams);
    return new Response("Done. Go back to the terminal.");
  },
});

const query = new URLSearchParams({
  client_id: "tower-web",
  redirect_uri: redirectUri,
  response_type: "code",
  scope: "openid",
  state,
  code_challenge: challenge,
  code_challenge_method: "S256",
});
// Instructions go to stderr, so `$(mise run dev:login)` holds only the token.
console.error(
  `Open this address to sign in or register:\n\n${issuer}/protocol/openid-connect/auth?${query}\n`,
);

const answer = await promise;
await server.stop();
const code = answer.get("code");
if (!code) throw new Error(`Keycloak did not sign you in: ${answer.get("error")}`);
const response = await fetch(`${issuer}/protocol/openid-connect/token`, {
  method: "POST",
  body: new URLSearchParams({
    grant_type: "authorization_code",
    client_id: "tower-web",
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  }),
});
if (!response.ok) throw new Error(`Keycloak refused the code: ${await response.text()}`);
const { access_token: token } = (await response.json()) as { access_token: string };
console.log(token);

# The web is one Next.js app that also signs people in

The web was three apps: `apps/shell`, a Bun server that signed people in and sent each path to its zone, and two Next.js apps, `apps/web` (clients) and `apps/admin` (administrators and staff). Since they share one version and are deployed together (ADR 0028), the split no longer buys anything: it costs three images, a hop on every page, full reloads between the two areas and a setup repeated in each. They become **one Next.js app, `apps/web`**, running on Node.js.

## Decision

- **Paths do not change.** `/auth/*` signs in and out, `/api/*` passes requests on to the API with the access token added, `/admin/*` is administration and the rest is for clients.
- **Tokens stay on the server.** The app is a confidential Keycloak client with PKCE, and the browser holds an `HttpOnly` cookie with a random id. A script injected in a page cannot take the session away, though it could still act while the page is open.
- **Pages call the API directly from the server**, with the token of the session. In the browser they call `/api/...`.
- **The app has no business rules.** Permissions stay in the API.
- **Sessions live in PostgreSQL**, with the hash of the id and the tokens encrypted with a key derived from it, so a copy of the database opens no session. A row lock lets one request renew them at a time, because a refresh token works once. The realm ends a session after 14 days without use, or 30 days in all.
- **Changes must come from our own pages.** Cookies are `SameSite=Lax`, and anything but `GET` and `HEAD` needs an `Origin` equal to `APP_URL`.
- **The app names its visitor to the API** in `x-tower-client`, signed with `CLIENT_ADDRESS_SECRET`, for the limits per address.
- **Native apps do not go through it.** They call the API with their own tokens.
- **The move signs nobody out and leaves the realm alone.** The Keycloak client, the schema `shell` and the names of the variables with secrets stay as they are.
- **`packages/zone` moves into the app**, which is its only user.

## Considered Options

- A shell in front of two zones: what we did. It kept administration apart, so it could be built and fail on its own, and the shell used 16 MB. We dropped it because the three are always released together.
- One Next.js app behind the shell: fewer changes, but still two images and a hop on every page.

## Consequences

- A failure or a deploy of the app takes clients and administration down together.
- Sign-in and the pass to the API are now ours to keep working inside Next.js: live streams (`text/event-stream`) must not be buffered or cut, uploads keep their limit of 10 MB, and the security headers stay. The tests of the shell move with the code.
- The API needs no change, and still sends no CORS headers.
- Clients and administration keep a root layout each, because their global styles differ, so moving between them still reloads the page until Tailwind replaces those styles.
- Next.js does not show a handler the address of a connection: without a trusted proxy, the server replaces `X-Forwarded-For` as each request arrives.
- Restricting scripts with a nonce, still pending, is done once.
- The app needs `DATABASE_URL` and the secret of the client, which only the shell had. `SHELL_URL`, `WEB_URL` and `ADMIN_URL` go away.

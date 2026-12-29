# A shell signs people in and sends each path to its zone

The web is two Next.js apps, `apps/web` (clients) and `apps/admin` (administrators and staff), and both need the same session and the same API. ADR 0018 left open how a browser would call the API, which sends no CORS headers.

## Decision

- **One address, three apps**: the two Next.js apps are zones (multi-zones) and `apps/shell`, a small Bun server, receives every request:

  | Path | Goes to |
  |---|---|
  | `/auth/*` | the shell: sign-in, the way back from Keycloak and sign-out |
  | `/api/*` | the API, with the access token added by the shell |
  | `/admin/*` | `apps/admin` (`basePath: "/admin"`) |
  | anything else | `apps/web` (its files under `/web-static`) |

- **Tokens stay on the server.** The shell is a confidential Keycloak client (`tower-shell`, with PKCE). The browser holds an `HttpOnly` cookie with a random id. A script injected in a page cannot take the session away, though it could still act while the page is open.
- **The shell has no pages and no business rules.** Permissions stay in the API. The proxy does not hide the API either: whatever a page can ask, anyone signed in can ask.
- **Zones never see a token.** In the browser they call `/api/...`; on their server they call the shell with the visitor's cookie (`packages/zone`).
- **Sessions live in PostgreSQL**, in the schema `shell`, which the shell creates by itself. The table has the hash of the id, and the tokens encrypted with a key derived from the id, so a copy of the database opens no session. Losing the table only signs people out.
- **People stay signed in.** The cookie outlives the browser, and the realm decides when a session ends: after 14 days without use, or 30 days in all. Both are variables of `infra/keycloak`. A shorter session is safer on a shared computer, where signing out is the only protection until then.
- **Renewing is serialised.** A refresh token works once and a page makes several requests at a time, so a row lock lets one request renew while the others wait, also between instances.
- **Changes must come from our own pages.** Cookies are `SameSite=Lax`, and anything but `GET` and `HEAD` needs an `Origin` equal to `APP_URL`.
- **The shell names its visitor to the API** in `x-tower-client`, signed with `CLIENT_ADDRESS_SECRET`, because a proxy between them may write `X-Forwarded-For` again and the limits per address need the real one.
- **Native apps do not use the shell.** They call the API with their own tokens.
- **The shell is not a Next.js app.** It has no pages, and Next.js lets any HTTP proxy route the zones. It is compiled to one executable, like the API (ADR 0016), and reads the zone addresses when it starts. In development it also passes on the WebSockets of hot reload.
- **The zones run on Node.js**, the server Next.js supports, on Alpine and with a small heap. Bun still installs, tests and checks their code.

Memory of each container after thousands of requests to nearly empty pages (one machine, 2026-12-27):

| App | Option | Memory |
|---|---|---|
| shell | Next.js on Node.js | 178 MB |
| shell | **Bun executable** | 16 MB |
| zone | Node.js on Debian slim | 176 MB |
| zone | Bun | 179 MB, with twice the requests per second |
| zone | **Node.js on Alpine, heap limited** | about 100 MB just after the load, 55 MB later |

## Consequences

- If the shell is down, all of the web is. It should change rarely.
- Links between zones are plain `<a>` elements and reload the page; `Link` only works inside a zone.
- Next.js cannot use `/api` or `/auth` for routes of its own in the zones.
- Both zones share an origin, so a script injected in `apps/web` could act for an administrator who opens it. The headers only restrict frames, forms, plugins and the base address; restricting scripts needs a nonce in each zone and is pending.

## Considered Options

- Tokens in the browser, with the API called directly or through a path route: one app less, but an injected script could steal the session, and each zone would renew on its own.
- A Next.js app as the shell, routing in `proxy.ts`: it worked, but used ten times the memory and showed the internal address of the zones in a header.
- The same logic inside `apps/web`: administration would stop whenever the client app does.
- A single Next.js app with both areas: simplest, but both would be built and deployed together.

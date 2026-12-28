# Keycloak holds identity; Tower holds access

Supersedes [ADR 0006](./0006-better-auth-inside-the-api.md) and the sign-in methods, bootstrap login and table names of [ADR 0013](./0013-identity-model-v1.md). Tower runs on a server that already has Keycloak for its apps, so Tower stops keeping accounts, passwords and sessions of its own.

## Decision

- **Keycloak** owns the realm `tower`: accounts, passwords, email verification, reset and sessions. **Tower** still owns Organizations, Roles, permissions and Invitations. Realm roles are not used.
- **The API accepts only access tokens** (`Authorization: Bearer`). It validates them locally with the realm's cached public keys: signature (RS256 only), `iss`, `exp` and `aud` (`tower-api`). It never sees passwords or refresh tokens.
- **A Person is found by the account id** (`sub`, in `people.keycloak_sub`), never by email alone.
- **Registration is open in Keycloak and grants nothing.** An account without a Person gets 403 everywhere. Accepting an Invitation, signed in with its email verified, creates the Person. This keeps the rule of ADR 0013: nobody enters without an Invitation or an approved Access Request.
- **Erasing a Person deletes the Keycloak account** through a confidential client that may only manage the realm's users. It runs last inside the transaction: if Keycloak fails, nothing is erased and the request can be completed again.
- Live queues end when the token that opened them expires; the client reconnects with a fresh one. `EventSource` cannot send the header, so clients read the stream with `fetch`.

## Consequences

- `POST /invitations/accept` needs an access token and takes only the invitation token. `POST /invitations/join` and `/api/auth/*` are gone.
- Magic links are gone: Keycloak does not include them. Passkeys depend on the realm's configuration, not on Tower.
- An email that belongs to a Person cannot be taken over by another account (409). An email changed in Keycloak does not change the one in Tower.
- Signing out does not cancel an access token already issued: it works until it expires (five minutes in this realm). Removing the Person or their Membership takes effect at once.
- `AUTH_SECRET` also signed Access Passes; that is its only use now, so it is called `ACCESS_PASS_SECRET`.
- The API sends no CORS headers. The first browser app that calls it directly will need them; the web does not, it goes through the shell ([ADR 0020](./0020-a-shell-in-front-of-the-web-zones.md)).

## Considered Options

- Better Auth with Keycloak as a social provider: keeps two session systems and its Prisma adapter.
- Tower calling Keycloak on every request (introspection): instant sign-out, but Keycloak becomes part of every request.

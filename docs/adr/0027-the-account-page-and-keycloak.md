# One account page; sign-in changes happen in Keycloak

A Person needs one place to manage their password, passkeys and sessions and to exercise their rights under the GDPR. Keycloak holds identity ([ADR 0018](./0018-keycloak-holds-identity.md)), and Tower should not start handling passwords for this.

## Decision

- **`/account` in `apps/web`** is that place, for clients and Staff alike.
- **Changes to how a Person signs in are Keycloak application-initiated actions**: the page links to `/auth/login?action=...`, the shell passes it on as `kc_action`, and Keycloak asks for what it needs on its own pages and comes back. The shell accepts only changing the password, adding a passkey or an authenticator app, and deleting a credential.
- **Tower reads credentials and sessions** through the administration API, with the client that already deletes accounts (`manage-users`), so the page can list them and sign sessions out.
- **Passkeys** are on in the realm: offered on the sign-in form, with discoverable credentials and user verification required.
- **Deleting the account files a deletion request in each Organization** the Person belongs to, which is the controller of that data and answers it ([ADR 0012](./0012-privacy-and-audit-from-v1.md)). Whoever belongs to none is erased at once.
- **A pending request can be withdrawn** by removing it; its Audit Records stay.

## Consequences

- Passkeys belong to the host of Keycloak (the relying party). Moving Keycloak to another domain leaves them unusable.
- Signing a session out stops its renewal; an access token already issued works until it expires (ADR 0018).
- The email cannot be changed by the Person: it is how Invitations and accounts match. It is a correction request.
- The native apps will need their own way to these screens.

## Considered Options

- Keycloak's account console: ready-made, but a second interface with its own look, and nothing about Tower's data.
- Password and passkey forms inside Tower: it would see passwords again, which ADR 0018 removed.

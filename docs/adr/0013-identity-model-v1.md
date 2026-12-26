# Identity model for v1: one login, many organizations, fixed permission catalog

> Partly superseded by [ADR 0018](./0018-keycloak-holds-identity.md): Keycloak holds identity.

Refines [ADR 0006](./0006-better-auth-inside-the-api.md) with the decisions taken before building identity.

- **One login, many Organizations.** A **Person** is one identity; belonging to an **Organization**, a **Client Account** or a **Building** is recorded per relationship, so the same Person can be **Staff** in one Organization and a **Member** in another. Clients show an organization selector after sign-in when there is more than one.
- **Permissions are a fixed catalog in code** (for example `reservations.cancel`). Each Organization creates and edits **Roles** by combining catalog keys; base roles are seeded. The code can reason about permissions because it defines them.
- **Sign-in methods:** email and password (verified email, reset by email), magic link, and passkeys. Social sign-in is out of v1. None of them creates a Person: magic link and password sign-up are disabled, and Persons enter only through an **Invitation** or an approved **Access Request**.
- **Bootstrap:** the platform super-admin runs a command that creates an Organization and sends the **Invitation** for its first administrator. There is no open registration.

## Consequences

- Better Auth tables are named after the domain (`people`, `sessions`, `accounts`, `verifications`, `passkeys`), not its defaults.
- Better Auth's generated columns are `timestamp` without time zone, so the API must run with `TZ=UTC`. Domain tables use `timestamptz`.

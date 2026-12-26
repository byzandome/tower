# Better Auth runs inside the API

> Superseded by [ADR 0018](./0018-keycloak-holds-identity.md): Keycloak holds identity.

One identity per **Person**, replacing the original's six user collections. Better Auth is mounted in the API on the same PostgreSQL database; web and admin use cookie sessions and the native apps use bearer tokens. The router checks the session (ADR 0016) and a granular, per-**Organization** editable RBAC on every endpoint. Entry is by **Invitation** or by **Access Request** that an administrator approves; there is no open sign-up.

The platform super-admin operates the instance only and sees customer data only through audited support access.

## Considered Options

- A separate auth service: stronger isolation, one more thing to operate.
- Better Auth inside a Next.js app: couples identity to one web app and complicates the native clients.

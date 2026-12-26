# Tower

Workspace and building-services platform: bookings, credits, service requests and news for organizations that share buildings.

> **Source-available, not open source.** Tower is licensed under [PolyForm Noncommercial 1.0.0](./LICENSE). You can read, run and modify it for noncommercial purposes; commercial use is not permitted. See [ADR 0002](./docs/adr/0002-polyform-noncommercial-license.md).

## Layout

```
apps/api        Bun, REST/OpenAPI
apps/web        Next.js, client-facing
apps/admin      Next.js, administrators and staff
apps/ios        SwiftUI
apps/android    Jetpack Compose
packages/       contracts, design tokens, i18n catalog, config
infra/keycloak  the realm that signs people in
```

Only what [docs/PLAN.md](./docs/PLAN.md) has reached exists so far.

## Getting started

Tools are pinned in `mise.toml`; nothing is installed globally. Docker is required for local services.

```sh
mise install
mise run setup
bun install
cp .env.example .env
mise run dev:up      # postgres, mailpit, Keycloak with Tower's realm, S3-compatible storage
bun run --filter @tower/api db:migrate
bun run --filter @tower/api dev    # http://localhost:3000/health
```

Everything runs on your machine; no account or server of ours is needed. Emails stay in Mailpit (<http://localhost:8025>), and Keycloak's administration is at <http://localhost:8080/admin> (`admin` / `admin`).

To enter, create an Organization, sign in with the invited email and accept the Invitation with the token of the link in Mailpit. There is no web app yet, so `dev:login` gives you the access token:

```sh
bun run --filter @tower/api platform:create-organization --name "Demo" --slug demo --admin-email you@example.com
TOKEN=$(mise run dev:login)
curl -X POST localhost:3000/invitations/accept -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"token":"<token of the link>"}'
curl localhost:3000/me -H "Authorization: Bearer $TOKEN"
```

Other tasks: `mise run dev:down`, `mise run dev:reset` (also deletes data), `mise run lint`, `mise run format`, `mise run test`.

## Documentation

- [GLOSSARY.md](./GLOSSARY.md): domain terms
- [docs/DEPLOY.md](./docs/DEPLOY.md): running Tower on a server
- [docs/adr](./docs/adr): architecture decisions
- [docs/PLAN.md](./docs/PLAN.md): phased roadmap
- [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md)

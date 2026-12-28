# Tower

Workspace and building-services platform: bookings, service requests, news and home leases for organizations that share buildings.

> **Source-available, not open source.** Tower is licensed under [PolyForm Noncommercial 1.0.0](./LICENSE). You can read, run and modify it for noncommercial purposes; commercial use is not permitted. See [ADR 0002](./docs/adr/0002-polyform-noncommercial-license.md).

## Layout

```
apps/api        Bun, REST/OpenAPI
apps/shell      Bun, sign-in and routing in front of web and admin
apps/web        Next.js, client-facing
apps/admin      Next.js, administrators and staff
apps/ios        SwiftUI
apps/android    Jetpack Compose
packages/       contracts, design tokens, i18n catalog, zone (shared by web and admin)
infra/keycloak  the realm that signs people in
```

Only what [docs/PLAN.md](./docs/PLAN.md) has reached exists so far.

## Getting started

You need git, [mise](https://mise.jdx.dev) (with its shell activation) and Docker. Every other tool is pinned in `mise.toml`; nothing is installed globally. Ports 1025, 3000 to 3003, 5432, 8025 and 8080 must be free.

```sh
git clone https://github.com/byzandome/tower.git && cd tower
mise trust
mise install
bun install
cp .env.example .env
mise run dev:up      # postgres, mailpit, Keycloak with Tower's realm
bun run --filter @tower/api db:migrate
mise run dev         # http://localhost:3001
```

Everything runs on your machine; no account or server of ours is needed. Emails stay in Mailpit (<http://localhost:8025>), and Keycloak's administration is at <http://localhost:8080/admin> (`admin` / `admin`).

To enter, create an Organization and open the link of the Invitation in Mailpit. It lets you register, verify your email (also in Mailpit) and accept:

```sh
bun run --filter @tower/api platform:create-organization --name "Demo" --slug demo --admin-email you@example.com
```

`mise run dev` starts four apps, and you only open the first one: the shell (3001), the API (3000), web (3002) and admin (3003). To call the API by hand:

```sh
TOKEN=$(mise run dev:login)
curl localhost:3000/me -H "Authorization: Bearer $TOKEN"
```

If your `.env` is from before the shell existed, copy the new variables from `.env.example`.

The tools for the coding-agent skills of this repository are optional and not installed by these steps (see [CONTRIBUTING.md](./CONTRIBUTING.md#setup)).

Other tasks: `mise run dev:down`, `mise run dev:reset` (also deletes data), `mise run lint`, `mise run format`, `mise run test`.

## Documentation

- [GLOSSARY.md](./GLOSSARY.md): domain terms
- [docs/DEPLOY.md](./docs/DEPLOY.md): running Tower on a server
- [docs/adr](./docs/adr): architecture decisions
- [docs/PLAN.md](./docs/PLAN.md): phased roadmap
- [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md)

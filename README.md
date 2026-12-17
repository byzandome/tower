# Tower

Workspace and building-services platform: bookings, credits, service requests and news for organizations that share buildings.

> **Source-available, not open source.** Tower is licensed under [PolyForm Noncommercial 1.0.0](./LICENSE). You can read, run and modify it for noncommercial purposes; commercial use is not permitted. See [ADR 0002](./docs/adr/0002-polyform-noncommercial-license.md).

## Layout

```
apps/api        NestJS + Fastify, REST/OpenAPI
apps/web        Next.js, client-facing
apps/admin      Next.js, administrators and staff
apps/ios        SwiftUI
apps/android    Jetpack Compose
packages/       contracts, design tokens, i18n catalog, config
```

Only what [docs/PLAN.md](./docs/PLAN.md) has reached exists so far.

## Getting started

Tools are pinned in `mise.toml`; nothing is installed globally. Docker is required for local services.

```sh
mise install
mise run setup
pnpm install
cp .env.example .env
mise run dev:up      # postgres, mailpit (UI on :8025), S3-compatible storage
```

Other tasks: `mise run dev:down`, `mise run dev:reset` (also deletes data), `mise run lint`, `mise run format`, `mise run test`.

## Documentation

- [GLOSSARY.md](./GLOSSARY.md): domain terms
- [docs/adr](./docs/adr): architecture decisions
- [docs/PLAN.md](./docs/PLAN.md): phased roadmap
- [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md)

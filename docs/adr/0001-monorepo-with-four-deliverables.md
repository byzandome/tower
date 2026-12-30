# One monorepo for API, web, admin, iOS and Android

> Later decisions: `apps/shell` stands in front of the web apps ([ADR 0020](./0020-a-shell-in-front-of-the-web-zones.md)), and the server apps share one version ([ADR 0028](./0028-one-version-for-the-server.md)).

Tower lives in a single repository: `apps/api` (Bun), `apps/web` (Next.js, clients), `apps/admin` (Next.js, administrators and staff), `apps/ios` and `apps/android`. A contract change (API spec, design tokens, strings) lands atomically with every client in one pull request. Tooling is pinned in `mise.toml` (no global binaries) and orchestrated by Bun and Turborepo, with Bun also linting, formatting and type-checking (see ADR 0016).

## Considered Options

- Separate repositories per app: independent pipelines, but contract changes need coordinated releases and drift is easy.
- Expo/React Native for mobile inside the monorepo: shares TypeScript, but rejected, see ADR 0010.

## Consequences

- Xcode and Gradle have their own build systems, so Turborepo only wraps them as tasks; iOS CI runs on macOS runners only when its paths change.
- oxfmt was in beta when chosen and Tailwind class sorting was unverified; revisit the formatter if it blocks the web apps.

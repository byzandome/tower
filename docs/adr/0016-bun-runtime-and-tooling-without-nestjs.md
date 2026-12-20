# Bun is the runtime, package manager and toolchain; the API no longer uses NestJS

Tower ran on Node with pnpm, a NestJS + Fastify API compiled by `tsc`, vitest with an SWC plugin (only to emit the decorator metadata Nest's dependency injection reads) and oxlint/oxfmt. Bun 1.5 covers all of it with one binary pinned in `mise.toml`, so this ADR changes the stack and supersedes the framework choice in [ADR 0005](./0005-modular-monolith-rest-openapi.md) and the guard in [ADR 0006](./0006-better-auth-inside-the-api.md).

## Decision

- **Package manager.** `bun install` with `bun.lock` and `workspaces` in the root `package.json`. The release-age delay pnpm applied is kept in `bunfig.toml` (`minimumReleaseAge`, one day, with the turbo packages excluded). Turborepo stays; Bun does not replace it.
- **Runtime and build.** The API runs on Bun and ships as ahead-of-time compiled executables: `bun build --compile --aot --trim` (`--trim` removes the Bun and Node.js APIs the code never calls) turns `src/main.ts` and `src/db/migrate.ts` into `dist/tower-api` and `dist/tower-migrate`, each a single file with Bun and every dependency inside, so the image needs no `node_modules`. Measured against the plain bundle on one machine: startup 58 ms instead of about 150 ms, 39 MB of memory instead of 60 MB, and no loss of throughput (`--trim` then takes 1.8 MB off the API executable and 4.6 MB off the migration one). An executable does not read `.env` or `bunfig.toml`, so the environment must hold the variables; the migration executable takes the folder of migrations from `MIGRATIONS_DIR` because it has no source tree. Type checking is `bun check`, and a type error fails the build.
- **Framework.** NestJS is gone. `src/http/` holds the whole HTTP layer: `route()` declares a route with zod schemas for params, query and body; `createFetch()` serves them from `Bun.serve` (session check, permission, rate limit, validation, errors in the `{ statusCode, message, error }` shape clients already know); `buildOpenApiDocument()` writes the OpenAPI document from the same schemas, so the contract cannot drift from validation. Better Auth's own handler serves `/api/auth/*`.
- **Wiring.** `src/app.ts` is the composition root: services are built there by hand, in order, with no container and no decorators. Controllers became `*.routes.ts` files that return a list of routes. Services keep their code; only the Nest decorators and tokens were removed.
- **Tests.** `bun test`, which provides `vitest` as a built-in module, so the test files did not change. Settings live in `bunfig.toml`; the Postgres Testcontainers harness is the same.
- **Lint, format, types.** `bun lint`, `bun fmt` and `bun check` read the existing `.oxlintrc.json` and `.oxfmtrc.json`. The oxlint and oxfmt packages were removed from the dev dependencies. A `lint`, `format` or `check` script that is not exactly the built-in command would run the script instead, so the root scripts are `bun lint ...`, `bun fmt` and `bun check .`.
- **JavaScript.** The remaining `.js` and `.mjs` sources (`packages/i18n`, `packages/design-tokens`) are TypeScript, run directly by Bun.

## Consequences

- The generated OpenAPI document changed in form (schemas are inline, there are no `operationId`s or tags, and no named `components`); the 106 operations are the same.
- Request validation is stricter in one way and looser in none: unknown keys are still rejected, and a malformed id is now a 400 before the permission lookup instead of a database error.
- Better Auth runs on Bun, covered by the API tests. Its CLI generated a different schema under `bun --bun`, which was the only reason to keep Node in the toolchain; [ADR 0017](./0017-prisma-replaces-drizzle.md) removes the CLI, and Node stays in `mise.toml` only for `agent-browser`.
- Production deployment is still undecided; `apps/api/Dockerfile` is a starting point (build from the repository root).

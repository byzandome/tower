# Prisma replaces Drizzle as the data layer

[ADR 0004](./0004-postgresql-with-drizzle.md) chose PostgreSQL through Drizzle. PostgreSQL stays; Drizzle is replaced by Prisma.

> **Updated on 2026-12-26: Prisma 8.** This record described Prisma 7.10. The API now uses Prisma 8, and the text below says how. The reasons to leave Drizzle still hold, except the Better Auth adapter, which left with Better Auth ([ADR 0018](./0018-keycloak-holds-identity.md)).

## Why

- The client compiles with `bun build --compile --aot --trim` and runs on Bun, migrations included (checked with a spike on PostgreSQL 18, and by the API tests on 17).
- One typed client with relations (`include`, `select`), instead of hand-written joins in about 430 statements.
- Prisma 8 has no generated client code and no engine: `contract emit` writes a JSON contract and its types. It also understands `CHECK` constraints and partial indexes, reads `date` and `time` columns as text, and reports PostgreSQL's own error codes.

## Decision

- `apps/api/prisma/contract.prisma` is the model. Tables keep their names through `@@map`; fields are camelCase through `@map`. `prisma contract emit` writes `contract.json` and `contract.d.ts` into `src/db/generated` (not committed); the root `postinstall`, `build`, `test` and `typecheck` run it, and the Dockerfile runs it through `build`. Queries go through `db.orm.public.<Model>`, or `tx.orm.public.<Model>` inside `db.transaction`.
- The Prisma 7 migrations were replaced by one initial Prisma 8 migration, because no database had been deployed. A development database made before this must be created again. `bun run db:diff` plans the next migration from the contract, offline. Commit the whole folder it writes, with `ops.json` and the snapshot: `tower-migrate` applies those.
- What the contract cannot say stays in SQL, in `custom.sql` next to the migration: the `EXCLUDE` constraint that forbids overlapping reservations (ADR 0007) and the triggers that make audit records, the ledger and consents append-only. After changing that file, run `bun <migration folder>/migration.ts` to write `ops.json` again, and only before the migration has been applied anywhere.
- `src/db/migrations.ts` applies the migrations with Prisma's control client, which does compile into `tower-migrate`. It holds an advisory lock around it, because Prisma alone makes a second simultaneous run fail instead of wait. `tower-migrate` reads the folder from `MIGRATIONS_DIR`.
- Raw SQL (`db.raw.sql`) remains where the ORM has no syntax: the locks on the wallet and the role assignment, the stock decrement, the rate limiter's upsert, the reminder claims, the dashboard's grouped counts, and the two inserts that skip a conflict with a partial unique index. Conditional claims (`UPDATE ... WHERE status = 'pending'`) use `updateAndCount`.
- A write by id that must find its row goes through `mustExist`, because `updateFirst` and `deleteFirst` return `null` instead of failing.

## Consequences

- Statements on one `tx` run one after another: a `Promise.all` on it fails.
- Relations loaded with a refinement (`include("person", (r) => r.select("name"))`) are typed as nullable even when the foreign key is required, so the code asserts them with `!`.
- The ORM cannot order by a boolean: pinned news are moved first in code.
- `src/db/errors.ts` reads PostgreSQL's code from `sqlState`.
- The `prisma` CLI brings `tar` 7, with known vulnerabilities, for its cloud deploy command, which we do not use. An override in the root `package.json` raises it to version 8. The CLI is a development dependency and is not in the image.

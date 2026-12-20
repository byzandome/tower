# PostgreSQL with Drizzle instead of MongoDB

> Superseded in its choice of Drizzle by [ADR 0017](./0017-prisma-replaces-drizzle.md); PostgreSQL stays.

The original used MongoDB with polymorphic references and mutable counters. Tower needs transactional ledger writes, database-enforced non-overlapping reservations (ADR 0007) and relational reporting, so it uses PostgreSQL through Drizzle. Better Auth has an official Drizzle adapter.

## Considered Options

- PostgreSQL with Prisma: larger ecosystem, but less control over range types and exclusion constraints.
- MongoDB again: less to relearn, but transactions and reports are weaker for a ledger.

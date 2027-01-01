# Modular monolith with clean layers, exposed as REST and OpenAPI

> As built, each context is one folder of `apps/api/src` with its routes and services, without a folder per layer, and all periodic work runs from the timer described below. pg-boss is not a dependency yet.

The API is one Bun deployable (NestJS was removed in ADR 0016) split by bounded context (identity, catalog, booking, leasing, requests, content, compliance). Each context has domain, application and infrastructure layers, and the domain has no framework imports. The contract is REST described by OpenAPI, from which Swift, Kotlin and TypeScript clients are generated.

## Considered Options

- tRPC: end-to-end types, but unusable by the native apps and third-party door integrations.
- Strict hexagonal/DDD with CQRS and an event bus: more ceremony than a project this size justifies.

## Consequences

- OpenAPI is the single source of truth for clients; CI fails when generated clients drift from the spec.
- Background work (reservation reminders, stock resets) runs as pg-boss jobs on PostgreSQL, and real-time queues use Server-Sent Events, so there is no Redis in v1. Reservation state is derived from time, not updated by a periodic job.
- Until a job needs retries or its own schedule, periodic work (reservation reminders, the daily stock reset) runs from a one-minute timer inside the API (`JOBS_ENABLED`, on by default). Every job claims what it does with a conditional update, so several instances can run it safely; moving it to pg-boss later changes only the trigger.
- Request events go through an in-process hub, so live queues and notifications work on one instance; several instances will need PostgreSQL `LISTEN/NOTIFY` behind the same interface.
- Rate limiting is a fixed-window counter in PostgreSQL (`rate_limit_buckets`, one atomic upsert per hit), so all instances count together and there is no Redis. A route opts in with `@RateLimit(...)`; the public ones do: access requests (10 an hour per address, 3 a day per email) and invitation acceptance (20 per 10 minutes per address). Requests that are refused still count. If the counter fails, the request goes through and the error is logged. The client address comes from `X-Forwarded-For` only when `TRUST_PROXY=true`, which must be set behind a proxy and never without one. Sign-in is limited by Keycloak (ADR 0018).

# Modular monolith with clean layers, exposed as REST and OpenAPI

The API is one NestJS + Fastify deployable split by bounded context (identity, catalog, booking, credits, requests, content, compliance). Each context has domain, application and infrastructure layers, and the domain has no framework imports. The contract is REST described by OpenAPI, from which Swift, Kotlin and TypeScript clients are generated.

## Considered Options

- tRPC: end-to-end types, but unusable by the native apps and third-party door integrations.
- Strict hexagonal/DDD with CQRS and an event bus: more ceremony than a project this size justifies.

## Consequences

- OpenAPI is the single source of truth for clients; CI fails when generated clients drift from the spec.
- Background work (reservation reminders, recharges, stock resets) runs as pg-boss jobs on PostgreSQL, and real-time queues use Server-Sent Events, so there is no Redis in v1. Reservation state is derived from time rather than a 30-second sweep.
- Until a job needs retries or its own schedule, periodic work (reservation reminders, the daily stock reset) runs from a one-minute timer inside the API (`JOBS_ENABLED`, on by default). Every job claims what it does with a conditional update, so several instances can run it safely; moving it to pg-boss later changes only the trigger.
- Request events go through an in-process hub, so live queues and notifications work on one instance; several instances will need PostgreSQL `LISTEN/NOTIFY` behind the same interface.

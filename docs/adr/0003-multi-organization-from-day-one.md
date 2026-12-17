# Multi-organization is part of the data model from day one

Every business record belongs to an **Organization**, and all queries are scoped by it. The original system served a single operator; adding isolation after the fact would touch every table, permission and report, while building it in costs little.

## Considered Options

- Single organization: simpler, but a later migration rewrites ownership everywhere.
- One self-hosted instance per customer: possible with this model, but we do not rely on it for isolation.

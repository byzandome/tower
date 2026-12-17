# Reservation overlaps are prevented by PostgreSQL, not application code

A **Reservable Service** has **Resources**. Exclusive **Resources** are protected by an `EXCLUDE` constraint on a `tstzrange`, and shared-capacity ones count occupied seats per slot inside a transaction. The original checked overlaps in application code, which races under concurrent requests.

## Consequences

- Booking rules (advance window, buffers, min/max duration, per-**Building** closures) are configuration, but the no-overlap guarantee is structural.
- Times are stored in UTC and shown in the **Building**'s time zone.

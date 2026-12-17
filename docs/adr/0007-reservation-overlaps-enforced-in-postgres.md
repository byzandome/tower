# Reservation overlaps are prevented by PostgreSQL, not application code

A **Reservable Service** has **Resources**. Exclusive **Resources** are protected by an `EXCLUDE` constraint on a `tstzrange`, and shared-capacity ones count occupied seats per slot inside a transaction. The original checked overlaps in application code, which races under concurrent requests.

## Consequences

- Booking rules (advance window, buffers, min/max duration, per-**Building** closures) are configuration, but the no-overlap guarantee is structural.
- Times are stored in UTC and shown in the **Building**'s time zone.
- The guard is `EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at, blocked_until) WITH &&)` over confirmed reservations of exclusive Resources, where `blocked_until` is the end plus the Service's buffer, so the buffer is structural too. It needs the `btree_gist` extension, which the migration creates; the production database role must be allowed to create it (or an administrator creates it once).
- Shared-capacity Resources lock the Resource row inside the booking transaction and sum the seats of overlapping reservations before inserting.

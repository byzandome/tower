CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- Two confirmed reservations of the same exclusive resource cannot overlap, buffer included.
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_no_overlap"
  EXCLUDE USING gist (
    "resource_id" WITH =,
    tstzrange("starts_at", "blocked_until") WITH &&
  ) WHERE ("status" = 'confirmed' AND "exclusive");

-- What the Prisma schema cannot say (ADR 0017), and the data that credits leave behind (ADR 0021).
-- Prices in credits have no value in euros: every service starts free until someone sets its price.
UPDATE public.services SET price_per_slot_cents = 0 WHERE reservable;
UPDATE public.roles SET permissions = array_remove(array_remove(permissions, 'credits.view'), 'credits.manage');
DROP FUNCTION public.reject_ledger_change();
-- A Unit has one Lease at a time. Without `ended_on` a Lease is still in force, even past `ends_on`.
ALTER TABLE leases ADD CONSTRAINT leases_no_overlap EXCLUDE USING gist (unit_id WITH =, daterange(starts_on, ended_on, '[]') WITH &&);

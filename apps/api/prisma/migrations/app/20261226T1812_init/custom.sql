-- What the Prisma schema cannot say: append-only triggers, and the exclusion constraint that stops
-- overlapping reservations (ADR 0017).
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE OR REPLACE FUNCTION public.reject_audit_record_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('tower.audit_purge', true) = 'on'
     AND OLD.occurred_at < now() - interval '12 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_records is append-only' USING ERRCODE = 'restrict_violation';
END;
$function$
;
CREATE OR REPLACE FUNCTION public.reject_ledger_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$function$
;
CREATE OR REPLACE FUNCTION public.reject_privacy_record_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$function$
;
ALTER TABLE reservations ADD CONSTRAINT reservations_no_overlap EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at, blocked_until) WITH &&) WHERE (((status = 'confirmed'::reservation_status) AND exclusive));
CREATE TRIGGER audit_records_no_truncate BEFORE TRUNCATE ON public.audit_records FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_record_change();
CREATE TRIGGER audit_records_no_update_delete BEFORE DELETE OR UPDATE ON public.audit_records FOR EACH ROW EXECUTE FUNCTION reject_audit_record_change();
CREATE TRIGGER consents_no_truncate BEFORE TRUNCATE ON public.consents FOR EACH STATEMENT EXECUTE FUNCTION reject_privacy_record_change();
CREATE TRIGGER consents_no_update_delete BEFORE DELETE OR UPDATE ON public.consents FOR EACH ROW EXECUTE FUNCTION reject_privacy_record_change();
CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON public.ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER ledger_entries_no_update_delete BEFORE DELETE OR UPDATE ON public.ledger_entries FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER privacy_notices_no_truncate BEFORE TRUNCATE ON public.privacy_notices FOR EACH STATEMENT EXECUTE FUNCTION reject_privacy_record_change();
CREATE TRIGGER privacy_notices_no_update_delete BEFORE DELETE OR UPDATE ON public.privacy_notices FOR EACH ROW EXECUTE FUNCTION reject_privacy_record_change();

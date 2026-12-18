-- Audit Records stay append-only, with one narrow exception (ADR 0012): a retention purge may
-- delete a record older than a year, and only inside a transaction that says so explicitly.
-- Updates and truncates stay impossible; so does deleting anything newer.
CREATE OR REPLACE FUNCTION "reject_audit_record_change"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('tower.audit_purge', true) = 'on'
     AND OLD.occurred_at < now() - interval '12 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_records is append-only' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "reject_audit_record_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_records is append-only' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "audit_records_no_update_delete"
BEFORE UPDATE OR DELETE ON "audit_records"
FOR EACH ROW EXECUTE FUNCTION "reject_audit_record_change"();
--> statement-breakpoint
CREATE TRIGGER "audit_records_no_truncate"
BEFORE TRUNCATE ON "audit_records"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_audit_record_change"();

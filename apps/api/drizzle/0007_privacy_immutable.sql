CREATE FUNCTION "reject_privacy_record_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "privacy_notices_no_update_delete"
BEFORE UPDATE OR DELETE ON "privacy_notices"
FOR EACH ROW EXECUTE FUNCTION "reject_privacy_record_change"();
--> statement-breakpoint
CREATE TRIGGER "privacy_notices_no_truncate"
BEFORE TRUNCATE ON "privacy_notices"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_privacy_record_change"();
--> statement-breakpoint
CREATE TRIGGER "consents_no_update_delete"
BEFORE UPDATE OR DELETE ON "consents"
FOR EACH ROW EXECUTE FUNCTION "reject_privacy_record_change"();
--> statement-breakpoint
CREATE TRIGGER "consents_no_truncate"
BEFORE TRUNCATE ON "consents"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_privacy_record_change"();

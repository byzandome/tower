CREATE TABLE "retention_policies" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"notifications_days" integer DEFAULT 180 NOT NULL,
	"access_requests_days" integer DEFAULT 365 NOT NULL,
	"invitations_days" integer DEFAULT 90 NOT NULL,
	"booking_details_months" integer DEFAULT 24 NOT NULL,
	"audit_months" integer,
	"last_run_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retention_policies_ranges" CHECK ("retention_policies"."notifications_days" between 30 and 3650 and "retention_policies"."access_requests_days" between 30 and 3650
        and "retention_policies"."invitations_days" between 7 and 3650 and "retention_policies"."booking_details_months" between 6 and 120
        and ("retention_policies"."audit_months" is null or "retention_policies"."audit_months" between 12 and 120))
);
--> statement-breakpoint
ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
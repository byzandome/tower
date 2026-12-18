CREATE TYPE "public"."delivery_status" AS ENUM('sent', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."message_channel" AS ENUM('email', 'push', 'inbox');--> statement-breakpoint
CREATE TABLE "message_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"channel" "message_channel" NOT NULL,
	"status" "delivery_status" NOT NULL,
	"error" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"person_id" uuid,
	"kind" text NOT NULL,
	"locale" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "retention_policies" DROP CONSTRAINT "retention_policies_ranges";--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "default_locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "push_devices" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "retention_policies" ADD COLUMN "messages_days" integer DEFAULT 180 NOT NULL;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_deliveries_message_id_index" ON "message_deliveries" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "messages_organization_id_created_at_index" ON "messages" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "messages_person_id_index" ON "messages" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "notifications" DROP COLUMN "title";--> statement-breakpoint
ALTER TABLE "notifications" DROP COLUMN "body";--> statement-breakpoint
ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_ranges" CHECK ("retention_policies"."notifications_days" between 30 and 3650 and "retention_policies"."access_requests_days" between 30 and 3650
        and "retention_policies"."invitations_days" between 7 and 3650 and "retention_policies"."messages_days" between 30 and 3650 and "retention_policies"."booking_details_months" between 6 and 120
        and ("retention_policies"."audit_months" is null or "retention_policies"."audit_months" between 12 and 120));
--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_locale_supported" CHECK ("locale" in ('en', 'es'));--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_locale_supported" CHECK ("default_locale" in ('en', 'es'));--> statement-breakpoint
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_locale_supported" CHECK ("locale" in ('en', 'es'));

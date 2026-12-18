CREATE TYPE "public"."reservation_status" AS ENUM('confirmed', 'cancelled');--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"blocked_until" timestamp with time zone NOT NULL,
	"seats" integer DEFAULT 1 NOT NULL,
	"exclusive" boolean NOT NULL,
	"status" "reservation_status" DEFAULT 'confirmed' NOT NULL,
	"credits_cost" integer NOT NULL,
	"credits_refunded" integer,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"checked_in_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservations_time_order" CHECK ("reservations"."starts_at" < "reservations"."ends_at" and "reservations"."ends_at" <= "reservations"."blocked_until"),
	CONSTRAINT "reservations_seats" CHECK ("reservations"."seats" >= 1)
);
--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_resource_fk" FOREIGN KEY ("resource_id","organization_id") REFERENCES "public"."resources"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservations_resource_id_starts_at_index" ON "reservations" USING btree ("resource_id","starts_at");--> statement-breakpoint
CREATE INDEX "reservations_person_id_starts_at_index" ON "reservations" USING btree ("person_id","starts_at");--> statement-breakpoint
CREATE INDEX "reservations_organization_id_starts_at_index" ON "reservations" USING btree ("organization_id","starts_at");
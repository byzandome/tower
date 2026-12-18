CREATE TYPE "public"."request_status" AS ENUM('open', 'delivered', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'request';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'request_refund';--> statement-breakpoint
CREATE TABLE "fulfillment_team_members" (
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fulfillment_team_members_service_id_person_id_pk" PRIMARY KEY("service_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"state_id" uuid,
	"status" "request_status" NOT NULL,
	"actor_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_credits" integer NOT NULL,
	CONSTRAINT "request_items_requestId_catalogItemId_unique" UNIQUE("request_id","catalog_item_id"),
	CONSTRAINT "request_items_quantity" CHECK ("request_items"."quantity" >= 1 and "request_items"."unit_credits" >= 0)
);
--> statement-breakpoint
CREATE TABLE "request_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "request_states_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "request_states_serviceId_position_unique" UNIQUE("service_id","position"),
	CONSTRAINT "request_states_position" CHECK ("request_states"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"state_id" uuid NOT NULL,
	"status" "request_status" DEFAULT 'open' NOT NULL,
	"note" text,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"credits_cost" integer NOT NULL,
	"credits_refunded" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "service_requests_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "service_requests_cost" CHECK ("service_requests"."credits_cost" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "fulfillment_team_members" ADD CONSTRAINT "fulfillment_team_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillment_team_members" ADD CONSTRAINT "fulfillment_team_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_events" ADD CONSTRAINT "request_events_actor_id_people_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_events" ADD CONSTRAINT "request_events_request_fk" FOREIGN KEY ("request_id","organization_id") REFERENCES "public"."service_requests"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_request_fk" FOREIGN KEY ("request_id","organization_id") REFERENCES "public"."service_requests"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_item_fk" FOREIGN KEY ("catalog_item_id","organization_id") REFERENCES "public"."catalog_items"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_states" ADD CONSTRAINT "request_states_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_state_fk" FOREIGN KEY ("state_id","organization_id") REFERENCES "public"."request_states"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_events_request_id_occurred_at_index" ON "request_events" USING btree ("request_id","occurred_at");--> statement-breakpoint
CREATE INDEX "service_requests_service_id_status_created_at_index" ON "service_requests" USING btree ("service_id","status","created_at");--> statement-breakpoint
CREATE INDEX "service_requests_person_id_created_at_index" ON "service_requests" USING btree ("person_id","created_at");--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_one_per_request" ON "ledger_entries" USING btree ("request_id","kind") WHERE "ledger_entries"."request_id" is not null;
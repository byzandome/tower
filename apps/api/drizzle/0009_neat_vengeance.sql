CREATE TYPE "public"."custom_field_type" AS ENUM('text', 'number', 'boolean', 'select');--> statement-breakpoint
CREATE TABLE "cancellation_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"hours_before" integer NOT NULL,
	"refund_percent" smallint NOT NULL,
	CONSTRAINT "cancellation_tiers_serviceId_hoursBefore_unique" UNIQUE("service_id","hours_before"),
	CONSTRAINT "cancellation_tiers_range" CHECK ("cancellation_tiers"."hours_before" >= 0 and "cancellation_tiers"."refund_percent" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price_credits" integer NOT NULL,
	"daily_stock" integer,
	"stock_remaining" integer,
	"last_reset_on" date,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_items_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "catalog_items_serviceId_name_unique" UNIQUE("service_id","name"),
	CONSTRAINT "catalog_items_price" CHECK ("catalog_items"."price_credits" >= 0),
	CONSTRAINT "catalog_items_stock" CHECK (("catalog_items"."daily_stock" is null and "catalog_items"."stock_remaining" is null)
        or ("catalog_items"."daily_stock" >= 0 and "catalog_items"."stock_remaining" between 0 and "catalog_items"."daily_stock"))
);
--> statement-breakpoint
CREATE TABLE "resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"name" text NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resources_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "resources_serviceId_name_unique" UNIQUE("service_id","name"),
	CONSTRAINT "resources_capacity" CHECK ("resources"."capacity" >= 1)
);
--> statement-breakpoint
CREATE TABLE "service_custom_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"type" "custom_field_type" NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"options" text[],
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "service_custom_fields_serviceId_key_unique" UNIQUE("service_id","key"),
	CONSTRAINT "service_custom_fields_select_options" CHECK ("service_custom_fields"."type" <> 'select' or coalesce(array_length("service_custom_fields"."options", 1), 0) > 0)
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"reservable" boolean DEFAULT false NOT NULL,
	"requestable" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"slot_minutes" integer,
	"credits_per_slot" integer,
	"min_slots" integer,
	"max_slots" integer,
	"advance_days" integer,
	"lead_minutes" integer,
	"buffer_minutes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "services_buildingId_name_unique" UNIQUE("building_id","name"),
	CONSTRAINT "services_has_a_kind" CHECK ("services"."reservable" or "services"."requestable"),
	CONSTRAINT "services_booking_rules" CHECK (not "services"."reservable" or (
        "services"."slot_minutes" > 0 and "services"."credits_per_slot" >= 0 and "services"."min_slots" >= 1
        and "services"."max_slots" >= "services"."min_slots" and "services"."advance_days" >= 0
        and "services"."lead_minutes" >= 0 and "services"."buffer_minutes" >= 0
      ))
);
--> statement-breakpoint
ALTER TABLE "cancellation_tiers" ADD CONSTRAINT "cancellation_tiers_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_custom_fields" ADD CONSTRAINT "service_custom_fields_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;
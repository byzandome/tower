CREATE TYPE "public"."building_type" AS ENUM('office', 'residential');--> statement-breakpoint
CREATE TABLE "building_closures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"day" date NOT NULL,
	"reason" text,
	CONSTRAINT "building_closures_buildingId_day_unique" UNIQUE("building_id","day")
);
--> statement-breakpoint
CREATE TABLE "building_opening_hours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"opens_at" time NOT NULL,
	"closes_at" time NOT NULL,
	CONSTRAINT "building_opening_hours_buildingId_weekday_unique" UNIQUE("building_id","weekday"),
	CONSTRAINT "weekday_range" CHECK ("building_opening_hours"."weekday" between 0 and 6),
	CONSTRAINT "opens_before_closes" CHECK ("building_opening_hours"."opens_at" < "building_opening_hours"."closes_at")
);
--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "building_type" NOT NULL,
	"time_zone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buildings_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "buildings_organizationId_name_unique" UNIQUE("organization_id","name")
);
--> statement-breakpoint
CREATE TABLE "floors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"name" text NOT NULL,
	"level" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floors_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "floors_buildingId_level_unique" UNIQUE("building_id","level")
);
--> statement-breakpoint
ALTER TABLE "building_closures" ADD CONSTRAINT "building_closures_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_opening_hours" ADD CONSTRAINT "building_opening_hours_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floors" ADD CONSTRAINT "floors_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;
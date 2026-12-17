CREATE TYPE "public"."client_account_kind" AS ENUM('company', 'residential_unit');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('owner', 'member');--> statement-breakpoint
CREATE TABLE "client_account_buildings" (
	"organization_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_account_buildings_client_account_id_building_id_pk" PRIMARY KEY("client_account_id","building_id")
);
--> statement-breakpoint
CREATE TABLE "client_account_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" "member_role" DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_account_members_clientAccountId_personId_unique" UNIQUE("client_account_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "client_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "client_account_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_accounts_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "client_accounts_organizationId_name_unique" UNIQUE("organization_id","name")
);
--> statement-breakpoint
ALTER TABLE "invitations" ALTER COLUMN "role_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "client_account_id" uuid;--> statement-breakpoint
ALTER TABLE "client_account_buildings" ADD CONSTRAINT "client_account_buildings_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_account_buildings" ADD CONSTRAINT "client_account_buildings_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_account_members" ADD CONSTRAINT "client_account_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_account_members" ADD CONSTRAINT "client_account_members_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "client_account_members_one_owner" ON "client_account_members" USING btree ("client_account_id") WHERE "client_account_members"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "client_account_members_person_id_index" ON "client_account_members" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_client_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_one_target" CHECK (("invitations"."role_id" is null) <> ("invitations"."client_account_id" is null));
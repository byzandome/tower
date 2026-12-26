-- Baseline: the first twenty migrations of the Drizzle history, squashed (ADR 0017).

-- From 0000_slow_whizzer.sql
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
CREATE TABLE "passkeys" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"user_id" uuid NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"created_at" timestamp,
	"aaguid" text
);
CREATE TABLE "people" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "people_email_unique" UNIQUE("email")
);
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_tokenHash_unique" UNIQUE("token_hash")
);
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_organizationId_personId_unique" UNIQUE("organization_id","person_id")
);
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"permissions" text[] NOT NULL,
	"is_base" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_organizationId_name_unique" UNIQUE("organization_id","name")
);
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_people_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "passkeys" ADD CONSTRAINT "passkeys_user_id_people_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_people_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "invitations" ADD CONSTRAINT "invitations_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_people_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "memberships" ADD CONSTRAINT "memberships_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "memberships" ADD CONSTRAINT "memberships_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "roles" ADD CONSTRAINT "roles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;CREATE INDEX "accounts_userId_idx" ON "accounts" USING btree ("user_id");CREATE INDEX "passkeys_userId_idx" ON "passkeys" USING btree ("user_id");CREATE INDEX "passkeys_credentialID_idx" ON "passkeys" USING btree ("credential_id");CREATE INDEX "sessions_userId_idx" ON "sessions" USING btree ("user_id");CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");CREATE INDEX "invitations_organization_id_email_index" ON "invitations" USING btree ("organization_id","email");CREATE INDEX "memberships_person_id_index" ON "memberships" USING btree ("person_id");

-- From 0001_mean_brother_voodoo.sql
CREATE TABLE "audit_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"actor_kind" text NOT NULL,
	"actor_person_id" uuid,
	"action" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "audit_records" ADD CONSTRAINT "audit_records_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;CREATE INDEX "audit_records_organization_id_occurred_at_index" ON "audit_records" USING btree ("organization_id","occurred_at");

-- From 0002_audit_records_immutable.sql
CREATE FUNCTION "reject_audit_record_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_records is append-only' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "audit_records_no_update_delete"
BEFORE UPDATE OR DELETE ON "audit_records"
FOR EACH ROW EXECUTE FUNCTION "reject_audit_record_change"();
CREATE TRIGGER "audit_records_no_truncate"
BEFORE TRUNCATE ON "audit_records"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_audit_record_change"();

-- From 0003_nosy_miek.sql
CREATE TYPE "public"."building_type" AS ENUM('office', 'residential');CREATE TABLE "building_closures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"day" date NOT NULL,
	"reason" text,
	CONSTRAINT "building_closures_buildingId_day_unique" UNIQUE("building_id","day")
);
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
ALTER TABLE "building_closures" ADD CONSTRAINT "building_closures_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "building_opening_hours" ADD CONSTRAINT "building_opening_hours_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "buildings" ADD CONSTRAINT "buildings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "floors" ADD CONSTRAINT "floors_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;

-- From 0004_fast_the_liberteens.sql
CREATE TYPE "public"."client_account_kind" AS ENUM('company', 'residential_unit');CREATE TYPE "public"."member_role" AS ENUM('owner', 'member');CREATE TABLE "client_account_buildings" (
	"organization_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_account_buildings_client_account_id_building_id_pk" PRIMARY KEY("client_account_id","building_id")
);
CREATE TABLE "client_account_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" "member_role" DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_account_members_clientAccountId_personId_unique" UNIQUE("client_account_id","person_id")
);
CREATE TABLE "client_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "client_account_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_accounts_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "client_accounts_organizationId_name_unique" UNIQUE("organization_id","name")
);
ALTER TABLE "invitations" ALTER COLUMN "role_id" DROP NOT NULL;ALTER TABLE "invitations" ADD COLUMN "client_account_id" uuid;ALTER TABLE "client_account_buildings" ADD CONSTRAINT "client_account_buildings_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "client_account_buildings" ADD CONSTRAINT "client_account_buildings_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "client_account_members" ADD CONSTRAINT "client_account_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "client_account_members" ADD CONSTRAINT "client_account_members_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;CREATE UNIQUE INDEX "client_account_members_one_owner" ON "client_account_members" USING btree ("client_account_id") WHERE "client_account_members"."role" = 'owner';CREATE INDEX "client_account_members_person_id_index" ON "client_account_members" USING btree ("person_id");ALTER TABLE "invitations" ADD CONSTRAINT "invitations_client_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "invitations" ADD CONSTRAINT "invitations_one_target" CHECK (("invitations"."role_id" is null) <> ("invitations"."client_account_id" is null));

-- From 0005_glossy_hawkeye.sql
CREATE TYPE "public"."access_request_status" AS ENUM('pending', 'approved', 'rejected');CREATE TABLE "access_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"message" text,
	"status" "access_request_status" DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "access_requests" ADD CONSTRAINT "access_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "access_requests" ADD CONSTRAINT "access_requests_decided_by_people_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;ALTER TABLE "access_requests" ADD CONSTRAINT "access_requests_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;CREATE UNIQUE INDEX "access_requests_one_pending" ON "access_requests" USING btree ("building_id","email") WHERE "access_requests"."status" = 'pending';CREATE INDEX "access_requests_organization_id_status_index" ON "access_requests" USING btree ("organization_id","status");

-- From 0006_left_mandroid.sql
CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"privacy_notice_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consents_privacyNoticeId_personId_unique" UNIQUE("privacy_notice_id","person_id")
);
CREATE TABLE "privacy_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" text NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_notices_organizationId_version_unique" UNIQUE("organization_id","version"),
	CONSTRAINT "privacy_notices_id_organizationId_unique" UNIQUE("id","organization_id")
);
ALTER TABLE "consents" ADD CONSTRAINT "consents_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "consents" ADD CONSTRAINT "consents_notice_fk" FOREIGN KEY ("privacy_notice_id","organization_id") REFERENCES "public"."privacy_notices"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "privacy_notices" ADD CONSTRAINT "privacy_notices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "privacy_notices" ADD CONSTRAINT "privacy_notices_published_by_people_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;CREATE INDEX "consents_person_id_index" ON "consents" USING btree ("person_id");

-- From 0007_privacy_immutable.sql
CREATE FUNCTION "reject_privacy_record_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "privacy_notices_no_update_delete"
BEFORE UPDATE OR DELETE ON "privacy_notices"
FOR EACH ROW EXECUTE FUNCTION "reject_privacy_record_change"();
CREATE TRIGGER "privacy_notices_no_truncate"
BEFORE TRUNCATE ON "privacy_notices"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_privacy_record_change"();
CREATE TRIGGER "consents_no_update_delete"
BEFORE UPDATE OR DELETE ON "consents"
FOR EACH ROW EXECUTE FUNCTION "reject_privacy_record_change"();
CREATE TRIGGER "consents_no_truncate"
BEFORE TRUNCATE ON "consents"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_privacy_record_change"();

-- From 0008_goofy_sage.sql
CREATE TYPE "public"."data_subject_request_status" AS ENUM('pending', 'completed', 'rejected');CREATE TYPE "public"."data_subject_request_type" AS ENUM('access', 'export', 'correction', 'deletion', 'objection');CREATE TABLE "data_subject_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"type" "data_subject_request_type" NOT NULL,
	"status" "data_subject_request_status" DEFAULT 'pending' NOT NULL,
	"details" text,
	"resolution_note" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "data_subject_requests" ADD CONSTRAINT "data_subject_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "data_subject_requests" ADD CONSTRAINT "data_subject_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "data_subject_requests" ADD CONSTRAINT "data_subject_requests_resolved_by_people_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;CREATE INDEX "data_subject_requests_organization_id_status_index" ON "data_subject_requests" USING btree ("organization_id","status");CREATE INDEX "data_subject_requests_person_id_index" ON "data_subject_requests" USING btree ("person_id");

-- From 0009_neat_vengeance.sql
CREATE TYPE "public"."custom_field_type" AS ENUM('text', 'number', 'boolean', 'select');CREATE TABLE "cancellation_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"hours_before" integer NOT NULL,
	"refund_percent" smallint NOT NULL,
	CONSTRAINT "cancellation_tiers_serviceId_hoursBefore_unique" UNIQUE("service_id","hours_before"),
	CONSTRAINT "cancellation_tiers_range" CHECK ("cancellation_tiers"."hours_before" >= 0 and "cancellation_tiers"."refund_percent" between 0 and 100)
);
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
ALTER TABLE "cancellation_tiers" ADD CONSTRAINT "cancellation_tiers_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "resources" ADD CONSTRAINT "resources_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "service_custom_fields" ADD CONSTRAINT "service_custom_fields_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "services" ADD CONSTRAINT "services_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "services" ADD CONSTRAINT "services_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;

-- From 0010_sad_meggan.sql
CREATE TYPE "public"."reservation_status" AS ENUM('confirmed', 'cancelled');CREATE TABLE "reservations" (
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
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "reservations" ADD CONSTRAINT "reservations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "reservations" ADD CONSTRAINT "reservations_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "reservations" ADD CONSTRAINT "reservations_resource_fk" FOREIGN KEY ("resource_id","organization_id") REFERENCES "public"."resources"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "reservations" ADD CONSTRAINT "reservations_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;CREATE INDEX "reservations_resource_id_starts_at_index" ON "reservations" USING btree ("resource_id","starts_at");CREATE INDEX "reservations_person_id_starts_at_index" ON "reservations" USING btree ("person_id","starts_at");CREATE INDEX "reservations_organization_id_starts_at_index" ON "reservations" USING btree ("organization_id","starts_at");

-- From 0011_reservation_overlap_guard.sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
-- Two confirmed reservations of the same exclusive resource cannot overlap, buffer included.
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_no_overlap"
  EXCLUDE USING gist (
    "resource_id" WITH =,
    tstzrange("starts_at", "blocked_until") WITH &&
  ) WHERE ("status" = 'confirmed' AND "exclusive");

-- From 0012_credits.sql
CREATE TYPE "public"."credit_request_status" AS ENUM('pending', 'approved', 'rejected');CREATE TYPE "public"."ledger_kind" AS ENUM('adjustment', 'recharge', 'reservation', 'refund');CREATE TABLE "allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"monthly_limit" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allocations_walletId_personId_unique" UNIQUE("wallet_id","person_id"),
	CONSTRAINT "allocations_limit_not_negative" CHECK ("allocations"."monthly_limit" >= 0)
);
CREATE TABLE "credit_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"reason" text,
	"status" "credit_request_status" DEFAULT 'pending' NOT NULL,
	"period" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_requests_amount_positive" CHECK ("credit_requests"."amount" > 0)
);
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"kind" "ledger_kind" NOT NULL,
	"person_id" uuid,
	"reservation_id" uuid,
	"period" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_amount_not_zero" CHECK ("ledger_entries"."amount" <> 0)
);
CREATE TABLE "wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"client_account_id" uuid NOT NULL,
	"monthly_recharge" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallets_id_organizationId_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "wallets_clientAccountId_unique" UNIQUE("client_account_id"),
	CONSTRAINT "wallets_recharge_not_negative" CHECK ("wallets"."monthly_recharge" >= 0)
);
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "allocations" ADD CONSTRAINT "allocations_wallet_fk" FOREIGN KEY ("wallet_id","organization_id") REFERENCES "public"."wallets"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "credit_requests" ADD CONSTRAINT "credit_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "credit_requests" ADD CONSTRAINT "credit_requests_decided_by_people_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "credit_requests" ADD CONSTRAINT "credit_requests_wallet_fk" FOREIGN KEY ("wallet_id","organization_id") REFERENCES "public"."wallets"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_wallet_fk" FOREIGN KEY ("wallet_id","organization_id") REFERENCES "public"."wallets"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "wallets" ADD CONSTRAINT "wallets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "wallets" ADD CONSTRAINT "wallets_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;CREATE INDEX "credit_requests_wallet_id_status_index" ON "credit_requests" USING btree ("wallet_id","status");CREATE UNIQUE INDEX "ledger_entries_one_per_reservation" ON "ledger_entries" USING btree ("reservation_id","kind") WHERE "ledger_entries"."reservation_id" is not null;CREATE UNIQUE INDEX "ledger_entries_one_recharge_per_period" ON "ledger_entries" USING btree ("wallet_id","period") WHERE "ledger_entries"."kind" = 'recharge';CREATE INDEX "ledger_entries_wallet_id_created_at_index" ON "ledger_entries" USING btree ("wallet_id","created_at");CREATE INDEX "ledger_entries_person_id_created_at_index" ON "ledger_entries" USING btree ("person_id","created_at");

-- From 0013_ledger_immutable.sql
CREATE FUNCTION "reject_ledger_change"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ledger_entries_no_update_delete"
BEFORE UPDATE OR DELETE ON "ledger_entries"
FOR EACH ROW EXECUTE FUNCTION "reject_ledger_change"();
CREATE TRIGGER "ledger_entries_no_truncate"
BEFORE TRUNCATE ON "ledger_entries"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_ledger_change"();

-- From 0014_requests.sql
CREATE TYPE "public"."request_status" AS ENUM('open', 'delivered', 'cancelled');ALTER TYPE "public"."ledger_kind" ADD VALUE 'request';ALTER TYPE "public"."ledger_kind" ADD VALUE 'request_refund';CREATE TABLE "fulfillment_team_members" (
	"organization_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fulfillment_team_members_service_id_person_id_pk" PRIMARY KEY("service_id","person_id")
);
CREATE TABLE "request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"state_id" uuid,
	"status" "request_status" NOT NULL,
	"actor_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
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
ALTER TABLE "ledger_entries" ADD COLUMN "request_id" uuid;ALTER TABLE "fulfillment_team_members" ADD CONSTRAINT "fulfillment_team_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "fulfillment_team_members" ADD CONSTRAINT "fulfillment_team_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "request_events" ADD CONSTRAINT "request_events_actor_id_people_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "request_events" ADD CONSTRAINT "request_events_request_fk" FOREIGN KEY ("request_id","organization_id") REFERENCES "public"."service_requests"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "request_items" ADD CONSTRAINT "request_items_request_fk" FOREIGN KEY ("request_id","organization_id") REFERENCES "public"."service_requests"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "request_items" ADD CONSTRAINT "request_items_item_fk" FOREIGN KEY ("catalog_item_id","organization_id") REFERENCES "public"."catalog_items"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "request_states" ADD CONSTRAINT "request_states_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_service_fk" FOREIGN KEY ("service_id","organization_id") REFERENCES "public"."services"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_account_fk" FOREIGN KEY ("client_account_id","organization_id") REFERENCES "public"."client_accounts"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_state_fk" FOREIGN KEY ("state_id","organization_id") REFERENCES "public"."request_states"("id","organization_id") ON DELETE no action ON UPDATE no action;CREATE INDEX "request_events_request_id_occurred_at_index" ON "request_events" USING btree ("request_id","occurred_at");CREATE INDEX "service_requests_service_id_status_created_at_index" ON "service_requests" USING btree ("service_id","status","created_at");CREATE INDEX "service_requests_person_id_created_at_index" ON "service_requests" USING btree ("person_id","created_at");ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;CREATE UNIQUE INDEX "ledger_entries_one_per_request" ON "ledger_entries" USING btree ("request_id","kind") WHERE "ledger_entries"."request_id" is not null;

-- From 0015_content.sql
CREATE TYPE "public"."push_platform" AS ENUM('ios', 'android');CREATE TABLE "news_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"building_id" uuid,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "notification_preferences" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"push" boolean DEFAULT true NOT NULL,
	"email" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "push_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"platform" "push_platform" NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_devices_token_unique" UNIQUE("token")
);
ALTER TABLE "reservations" ADD COLUMN "start_reminder_sent_at" timestamp with time zone;ALTER TABLE "reservations" ADD COLUMN "end_reminder_sent_at" timestamp with time zone;ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_building_fk" FOREIGN KEY ("building_id","organization_id") REFERENCES "public"."buildings"("id","organization_id") ON DELETE no action ON UPDATE no action;ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "notifications" ADD CONSTRAINT "notifications_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;CREATE INDEX "news_posts_organization_id_published_at_index" ON "news_posts" USING btree ("organization_id","published_at");CREATE INDEX "notifications_person_id_created_at_index" ON "notifications" USING btree ("person_id","created_at");CREATE INDEX "push_devices_person_id_index" ON "push_devices" USING btree ("person_id");

-- From 0016_retention.sql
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
ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;

-- From 0017_audit_retention_purge.sql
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

-- From 0018_rate_limit.sql
CREATE TABLE "rate_limit_buckets" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limit_buckets_key_window_start_pk" PRIMARY KEY("key","window_start")
);
CREATE INDEX "rate_limit_buckets_window_start_index" ON "rate_limit_buckets" USING btree ("window_start");

-- From 0019_messages.sql
CREATE TYPE "public"."delivery_status" AS ENUM('sent', 'failed', 'skipped');CREATE TYPE "public"."message_channel" AS ENUM('email', 'push', 'inbox');CREATE TABLE "message_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"channel" "message_channel" NOT NULL,
	"status" "delivery_status" NOT NULL,
	"error" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"person_id" uuid,
	"kind" text NOT NULL,
	"locale" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "retention_policies" DROP CONSTRAINT "retention_policies_ranges";ALTER TABLE "organizations" ADD COLUMN "default_locale" text DEFAULT 'en' NOT NULL;ALTER TABLE "people" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;ALTER TABLE "push_devices" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;ALTER TABLE "retention_policies" ADD COLUMN "messages_days" integer DEFAULT 180 NOT NULL;ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;ALTER TABLE "messages" ADD CONSTRAINT "messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;ALTER TABLE "messages" ADD CONSTRAINT "messages_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;CREATE INDEX "message_deliveries_message_id_index" ON "message_deliveries" USING btree ("message_id");CREATE INDEX "messages_organization_id_created_at_index" ON "messages" USING btree ("organization_id","created_at");CREATE INDEX "messages_person_id_index" ON "messages" USING btree ("person_id");ALTER TABLE "notifications" DROP COLUMN "title";ALTER TABLE "notifications" DROP COLUMN "body";ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_ranges" CHECK ("retention_policies"."notifications_days" between 30 and 3650 and "retention_policies"."access_requests_days" between 30 and 3650
        and "retention_policies"."invitations_days" between 7 and 3650 and "retention_policies"."messages_days" between 30 and 3650 and "retention_policies"."booking_details_months" between 6 and 120
        and ("retention_policies"."audit_months" is null or "retention_policies"."audit_months" between 12 and 120));
ALTER TABLE "people" ADD CONSTRAINT "people_locale_supported" CHECK ("locale" in ('en', 'es'));ALTER TABLE "organizations" ADD CONSTRAINT "organizations_locale_supported" CHECK ("default_locale" in ('en', 'es'));ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_locale_supported" CHECK ("locale" in ('en', 'es'));

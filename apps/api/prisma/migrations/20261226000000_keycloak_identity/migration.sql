-- Keycloak holds accounts, passwords and sessions (ADR 0018); a Person points to its account.
ALTER TABLE "people" ADD COLUMN "keycloak_sub" text;
ALTER TABLE "people" ADD CONSTRAINT "people_keycloak_sub_unique" UNIQUE ("keycloak_sub");
ALTER TABLE "people" DROP COLUMN "email_verified";
ALTER TABLE "people" DROP COLUMN "image";
DROP TABLE "accounts";
DROP TABLE "passkeys";
DROP TABLE "sessions";
DROP TABLE "verifications";

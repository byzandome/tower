import "reflect-metadata";
import { parseArgs } from "node:util";
import { loadEnv } from "../config/env.ts";
import { createDb } from "../db/client.ts";
import { createMailer } from "../mail/mailer.ts";
import { Messages } from "../messages/messages.ts";
import { LoggingPushProvider } from "../notifications/push-provider.ts";
import { isLocale } from "../i18n/i18n.ts";
import { AuditService } from "../audit/audit.service.ts";
import { InvitationsService } from "../access/invitations.service.ts";
import { OrganizationsService } from "../access/organizations.service.ts";
import { roles } from "../db/schema/index.ts";
import { and, eq } from "drizzle-orm";

// Platform super-admin command (ADR 0013): the only way an Organization comes to exist.
//   pnpm --filter @tower/api platform:create-organization --name "Mirador Realty" --slug mirador --admin-email ana@example.com --locale es
const { values } = parseArgs({
  options: {
    name: { type: "string" },
    slug: { type: "string" },
    "admin-email": { type: "string" },
    locale: { type: "string", default: "en" },
  },
});
if (!values.name || !values.slug || !values["admin-email"]) {
  console.error("Usage: --name <name> --slug <slug> --admin-email <email> [--locale en|es]");
  process.exit(1);
}
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(values.slug)) {
  console.error("--slug must be lower case letters, digits and hyphens");
  process.exit(1);
}

if (!isLocale(values.locale)) {
  console.error("--locale must be en or es");
  process.exit(1);
}

const env = loadEnv();
const { db, pool } = createDb(env.databaseUrl);
const mailer = createMailer(env);
const audit = new AuditService(db);

const { organization } = await new OrganizationsService(db, audit).create({
  name: values.name,
  slug: values.slug,
  defaultLocale: values.locale,
});
const [administrator] = await db
  .select()
  .from(roles)
  .where(and(eq(roles.organizationId, organization.id), eq(roles.name, "Administrator")));
await new InvitationsService(
  db,
  new Messages(db, mailer, new LoggingPushProvider()),
  env,
  audit,
).invite({
  organizationId: organization.id,
  email: values["admin-email"],
  roleId: administrator!.id,
  invitedBy: null,
});
console.log(
  `Created ${organization.name} (${organization.slug}); invitation sent to ${values["admin-email"]}`,
);
await pool.end();

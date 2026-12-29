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

// Platform super-admin command (ADR 0013): the only way an Organization comes to exist.
//   bun run --filter @tower/api platform:create-organization --name "Mirador Realty" --slug mirador --admin-email ana@example.com --locale es
// The image has it compiled, as ./tower-create-organization, with the same options.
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
const { db, close } = createDb(env.databaseUrl);
const mailer = createMailer(env);
const audit = new AuditService(db);

const { organization } = await new OrganizationsService(db, audit).create({
  name: values.name,
  slug: values.slug,
  defaultLocale: values.locale,
});
const administrator = await db.orm.public.Roles.where({
  organizationId: organization.id,
  name: "Administrator",
}).firstOrThrow();
await new InvitationsService(
  db,
  new Messages(db, mailer, new LoggingPushProvider(), env),
  env,
  audit,
).invite({
  organizationId: organization.id,
  email: values["admin-email"],
  roleId: administrator.id,
  invitedBy: null,
});
console.log(
  `Created ${organization.name} (${organization.slug}); invitation sent to ${values["admin-email"]}`,
);
await close();

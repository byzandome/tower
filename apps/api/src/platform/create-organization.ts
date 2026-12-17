import "reflect-metadata";
import { parseArgs } from "node:util";
import { loadEnv } from "../config/env.js";
import { createDb } from "../db/client.js";
import { createMailer } from "../mail/mailer.js";
import { InvitationsService } from "../access/invitations.service.js";
import { OrganizationsService } from "../access/organizations.service.js";
import { roles } from "../db/schema/index.js";
import { and, eq } from "drizzle-orm";

// Platform super-admin command (ADR 0013): the only way an Organization comes to exist.
//   pnpm --filter @tower/api platform:create-organization --name "Mirador Realty" --slug mirador --admin-email ana@example.com
const { values } = parseArgs({
  options: {
    name: { type: "string" },
    slug: { type: "string" },
    "admin-email": { type: "string" },
  },
});
if (!values.name || !values.slug || !values["admin-email"]) {
  console.error("Usage: --name <name> --slug <slug> --admin-email <email>");
  process.exit(1);
}
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(values.slug)) {
  console.error("--slug must be lower case letters, digits and hyphens");
  process.exit(1);
}

const env = loadEnv();
const { db, pool } = createDb(env.databaseUrl);
const mailer = createMailer(env);

const { organization } = await new OrganizationsService(db).create({
  name: values.name,
  slug: values.slug,
});
const [administrator] = await db
  .select()
  .from(roles)
  .where(and(eq(roles.organizationId, organization.id), eq(roles.name, "Administrator")));
await new InvitationsService(db, mailer, env).invite({
  organizationId: organization.id,
  email: values["admin-email"],
  roleId: administrator!.id,
  invitedBy: null,
});
console.log(
  `Created ${organization.name} (${organization.slug}); invitation sent to ${values["admin-email"]}`,
);
await pool.end();

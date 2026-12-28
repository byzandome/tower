/**
 * The permission catalog is fixed in code (ADR 0013). Organizations build Roles by combining
 * these keys; nothing else can be granted. Add keys here as each feature lands.
 */
export const PERMISSIONS = [
  "organization.update",
  "people.view",
  "people.invite",
  "roles.manage",
  "audit.view",
  "buildings.view",
  "buildings.manage",
  "client_accounts.view",
  "client_accounts.manage",
  "units.view",
  "units.manage",
  "leases.view",
  "leases.manage",
  "expenses.view",
  "expenses.manage",
  "access_requests.view",
  "access_requests.review",
  "privacy.manage",
  "privacy.requests",
  "catalog.view",
  "catalog.manage",
  "reservations.view",
  "reservations.manage",
  "reservations.validate",
  "requests.view",
  "requests.manage",
  "requests.fulfil",
  "content.manage",
  "reports.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Roles every Organization starts with. Administrators hold the whole catalog. */
export const BASE_ROLES: readonly { name: string; permissions: readonly Permission[] }[] = [
  { name: "Administrator", permissions: PERMISSIONS },
];

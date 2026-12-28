import { load, localeOf, type Organization, session, translator } from "@tower/zone";
import { notFound } from "next/navigation";

/** The Organization of a page, with what the visitor may do in it, and the texts of the page. */
export async function workplace(organizationId: string, path = "") {
  const here = `/admin/organizations/${organizationId}${path}`;
  const organizations = await load<Organization[]>("/me/organizations", here);
  const organization = organizations.find(({ id }) => id === organizationId);
  if (!organization) notFound();
  const locale = await localeOf(await session());
  return {
    organization,
    can: (permission: string) => organization.permissions.includes(permission),
    /** Reads something of the Organization. */
    read: <Data>(resource: string) =>
      load<Data>(`/organizations/${organizationId}${resource}`, here),
    locale,
    t: translator(locale),
  };
}

export interface Building {
  id: string;
  name: string;
  type: "office" | "residential";
  timeZone: string;
}

export interface Floor {
  id: string;
  name: string;
  level: number;
}

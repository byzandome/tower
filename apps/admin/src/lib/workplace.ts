import { api, load, localeOf, type Organization, session, translator } from "@tower/zone";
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
    /** Whether the visitor works for more than one. */
    several: organizations.length > 1,
    can: (permission: string) => organization.permissions.includes(permission),
    /** Reads something of the Organization. */
    read: <Data>(resource: string) =>
      load<Data>(`/organizations/${organizationId}${resource}`, here),
    /** The same for something that may be gone by now, without giving up the page. */
    find: async <Data>(resource: string) => {
      const response = await api(`/organizations/${organizationId}${resource}`);
      return response.ok ? ((await response.json()) as Data) : undefined;
    },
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

/** A row of `/portfolio/buildings`. */
export interface BuildingRow {
  id: string;
  name: string;
  type: "office" | "residential";
  units: number;
  leased: number;
  vacant: number;
  sold: number;
  rentCents: number;
}

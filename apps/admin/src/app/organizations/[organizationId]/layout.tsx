import type { ReactNode } from "react";
import styles from "../../../lib/admin.module.css";
import { NavLink } from "../../../lib/nav-link.tsx";
import { workplace } from "../../../lib/workplace.ts";

type Props = { params: Promise<{ organizationId: string }>; children: ReactNode };

export default async function OrganizationLayout({ params, children }: Props) {
  const { organizationId } = await params;
  const { organization, can, t, several } = await workplace(organizationId);
  const home = `/organizations/${organizationId}`;
  const places = [
    ["units.view", home, t("nav.summary")],
    ["buildings.view", `${home}/buildings`, t("buildings.title")],
    ["units.view", `${home}/units`, t("units.title")],
    ["leases.view", `${home}/leases`, t("leases.title")],
    ["expenses.view", `${home}/expenses`, t("expenses.title")],
    ["catalog.view", `${home}/areas`, t("areas.title")],
    ["reservations.view", `${home}/reservations`, t("reservations.title")],
    ["privacy.requests", `${home}/privacy-requests`, t("requests_queue.title")],
  ] as const;
  return (
    <div className={styles.frame}>
      <header className={styles.side}>
        <p className={styles.brand}>Tower</p>
        <p className={styles.organization}>{organization.name}</p>
        <nav aria-label={t("nav.menu")}>
          <ul className={styles.menu}>
            {places
              .filter(([permission]) => can(permission))
              .map(([, href, label]) => (
                <li key={href}>
                  <NavLink href={href} exact={href === home}>
                    {label}
                  </NavLink>
                </li>
              ))}
          </ul>
        </nav>
        <div className={styles.account}>
          {several && <a href="/admin">{t("nav.other_organization")}</a>}
          {/* Another zone: a plain link, because `Link` cannot cross (ADR 0020). */}
          <a href="/">{t("nav.client_area")}</a>
          <a href="/account">{t("nav.account")}</a>
          <form method="post" action="/auth/logout">
            <button>{t("session.sign_out")}</button>
          </form>
        </div>
      </header>
      <main className={styles.main}>{children}</main>
    </div>
  );
}

import { load, localeOf, type Organization, session, signInPath, translator } from "@/shared";
import { styles } from "@/shared/ui";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plain } from "@/admin/plain.tsx";

/** Anyone signed in may open this page; what they read or change, the API decides. */
export default async function Administration() {
  const current = await session();
  const t = translator(await localeOf(current));
  if (current.state !== "signed-in")
    return (
      <Plain>
        <div className={styles.group}>
          <h1>{t("nav.admin")}</h1>
          {current.state === "unavailable" && <p>{t("session.unavailable")}</p>}
          {current.state === "no-person" && <p>{t("session.no_person")}</p>}
          {current.state === "signed-out" && (
            <a className={styles.button} href={signInPath("/admin")}>
              {t("session.sign_in")}
            </a>
          )}
        </div>
      </Plain>
    );

  const organizations = await load<Organization[]>("/me/organizations", "/admin");
  if (organizations.length === 1) redirect(`/admin/organizations/${organizations[0]!.id}`);
  return (
    <Plain>
      <div className={styles.group}>
        <h1>{t(organizations.length > 0 ? "organizations.title" : "nav.admin")}</h1>
        {organizations.length === 0 && <p>{t("organizations.empty")}</p>}
        <ul className={styles.list}>
          {organizations.map((organization) => (
            <li key={organization.id}>
              <Link className={styles.row} href={`/admin/organizations/${organization.id}`}>
                <strong>{organization.name}</strong>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Plain>
  );
}

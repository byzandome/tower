import { localeOf, session, signInPath, translator } from "@tower/zone";

/** Anyone signed in sees this page; what they may read or change, the API decides. */
export default async function Administration() {
  const current = await session();
  const t = translator(await localeOf(current));
  return (
    <>
      <h1>{t("nav.admin")}</h1>
      {current.state === "unavailable" && <p>{t("session.unavailable")}</p>}
      {current.state === "no-person" && <p>{t("session.no_person")}</p>}
      {current.state === "signed-out" && <a href={signInPath("/admin")}>{t("session.sign_in")}</a>}
      {current.state === "signed-in" && (
        <p>{t("home.greeting.signed_in", { name: current.person.name })}</p>
      )}
      {/* Another zone: a plain link, because `Link` cannot cross (ADR 0020). */}
      <p>
        <a href="/">{t("nav.client_area")}</a>
      </p>
    </>
  );
}

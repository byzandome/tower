import { localeOf, session, translator } from "@tower/zone";
import { Welcome } from "./welcome.tsx";

type Props = { searchParams: Promise<{ sign_in?: string }> };

export default async function Home({ searchParams }: Props) {
  const current = await session();
  const t = translator(await localeOf(current));
  if (current.state === "unavailable") return <p>{t("session.unavailable")}</p>;
  if (current.state === "signed-out")
    return <Welcome t={t} failed={(await searchParams).sign_in === "failed"} />;
  return (
    <>
      {current.state === "signed-in" ? (
        <>
          <h1>{t("home.greeting.signed_in", { name: current.person.name })}</h1>
          {/* Another zone: a plain link, because `Link` cannot cross (ADR 0020). */}
          <p>
            <a href="/admin">{t("nav.admin")}</a>
          </p>
        </>
      ) : (
        <p>{t("session.no_person")}</p>
      )}
      <form method="post" action="/auth/logout">
        <button>{t("session.sign_out")}</button>
      </form>
    </>
  );
}

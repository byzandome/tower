import { localeOf, session, signInPath, translator } from "@tower/zone";
import { styles } from "@tower/zone/ui";
import { AcceptInvitation } from "./accept-invitation.tsx";

type Props = { searchParams: Promise<{ token?: string }> };

/** Where the link of an Invitation email leads. */
export default async function Invitation({ searchParams }: Props) {
  const { token = "" } = await searchParams;
  const current = await session();
  const locale = await localeOf(current);
  const t = translator(locale);
  return (
    <div className={styles.group}>
      <h1>{t("invitation.title")}</h1>
      {current.state === "unavailable" && <p>{t("session.unavailable")}</p>}
      {current.state === "signed-out" && (
        <>
          <p>{t("invitation.sign_in_first")}</p>
          <a
            className={styles.button}
            href={signInPath(`/invitations/accept?token=${encodeURIComponent(token)}`)}
          >
            {t("session.sign_in")}
          </a>
        </>
      )}
      {(current.state === "signed-in" || current.state === "no-person") && (
        <AcceptInvitation token={token} locale={locale} />
      )}
    </div>
  );
}

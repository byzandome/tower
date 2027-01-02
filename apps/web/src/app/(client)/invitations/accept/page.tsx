import { buttonVariants } from "@/components/ui/button.tsx";
import { cn } from "cn";
import { localeOf, session, signInPath, translator } from "@/shared";
import { styles } from "@/shared/ui";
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
            className={cn(buttonVariants({ className: "justify-self-start no-underline" }))}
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

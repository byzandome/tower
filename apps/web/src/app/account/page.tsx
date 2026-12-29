import { api, load, localeOf, session, signInPath, translator } from "@tower/zone";
import { ApiForm, Field, formMessages, Select, styles } from "@tower/zone/ui";
import { redirect } from "next/navigation";
import {
  DeletionPanel,
  type Privacy,
  PrivacyPanel,
  type Security,
  SecurityPanel,
} from "../../lib/account.tsx";

type Props = { searchParams: Promise<{ account_action?: string }> };

const OUTCOMES = ["success", "cancelled", "error"] as const;

export default async function Account({ searchParams }: Props) {
  const current = await session();
  const locale = await localeOf(current);
  const t = translator(locale);
  if (current.state === "signed-out") redirect(signInPath("/account"));
  if (current.state === "unavailable") return <p>{t("session.unavailable")}</p>;
  // Also what is left for a moment after erasing the account.
  if (current.state === "no-person") return <p>{t("session.no_person")}</p>;

  const [privacy, security, asked] = await Promise.all([
    load<Privacy[]>("/me/privacy", "/account"),
    // Keycloak not answering must not take the rest of the page with it.
    api("/me/security").then(async (response) =>
      response.ok ? ((await response.json()) as Security) : undefined,
    ),
    searchParams,
  ]);
  const outcome = OUTCOMES.find((value) => value === asked.account_action);
  const messages = formMessages(t);
  const { person } = current;
  return (
    <div className={styles.stack}>
      <h1>{t("account.title")}</h1>
      {outcome && (
        <p role="status" className={outcome === "error" ? styles.alert : styles.done}>
          {t(`account.action.${outcome}`)}
        </p>
      )}
      <div className={styles.columns}>
        <section className={styles.panel}>
          <h2>{t("account.profile")}</h2>
          <ApiForm method="PUT" action="/me/name" submit={t("common.save")} messages={messages}>
            <Field
              label={t("account.name")}
              name="name"
              defaultValue={person.name}
              autoComplete="name"
              maxLength={200}
              required
            />
          </ApiForm>
          <p>
            <strong>{person.email}</strong>
            <br />
            <span className={styles.soft}>{t("account.email.explain")}</span>
          </p>
          <ApiForm method="PUT" action="/me/locale" submit={t("common.save")} messages={messages}>
            <Select
              label={t("account.language")}
              name="locale"
              defaultValue={locale}
              options={(["en", "es"] as const).map((value) => ({
                value,
                label: t(`account.language.${value}`),
              }))}
            />
          </ApiForm>
        </section>
        {security ? (
          <SecurityPanel t={t} locale={locale} security={security} />
        ) : (
          <section className={styles.panel}>
            <h2>{t("security.title")}</h2>
            <p>{t("security.unavailable")}</p>
          </section>
        )}
        <PrivacyPanel t={t} locale={locale} privacy={privacy} />
        <DeletionPanel t={t} privacy={privacy} />
      </div>
    </div>
  );
}

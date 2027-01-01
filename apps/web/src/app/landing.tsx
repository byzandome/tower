import { signInPath, type translator } from "@tower/zone";
import styles from "./landing.module.css";

/** What the building offers, from the top floor down. */
const FLOORS = ["lease", "expenses", "meters", "reserve"] as const;

/** What a visitor sees before signing in. Its wall is the one of infra/keycloak/themes/tower. */
export function Landing({ t, failed }: { t: ReturnType<typeof translator>; failed: boolean }) {
  const signIn = (
    <a className={styles.button} href={signInPath("/")}>
      {t("session.sign_in")}
    </a>
  );
  return (
    <div className={styles.page}>
      <header className={`${styles.top} glass`}>
        <p className={styles.mark}>Tower</p>
        {signIn}
      </header>

      <div className={styles.hero}>
        <h1>{t("landing.title")}</h1>
        <p>{t("landing.lead")}</p>
        {failed && (
          <p role="alert" className={styles.alert}>
            {t("session.sign_in_failed")}
          </p>
        )}
      </div>

      <section className={styles.building} aria-label={t("landing.floors")}>
        {FLOORS.map((floor) => (
          <div key={floor} className={styles.floor}>
            <div className={styles.windows} aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <div>
              <h2>{t(`landing.${floor}.title`)}</h2>
              <p>{t(`landing.${floor}.text`)}</p>
            </div>
          </div>
        ))}
        <div className={`${styles.floor} ${styles.ground}`}>
          <div className={styles.door} aria-hidden="true" />
          <div>
            <h2>{t("landing.enter.title")}</h2>
            <p>{t("home.signed_out.new_here")}</p>
            {signIn}
          </div>
        </div>
      </section>

      <section>
        <h2>{t("landing.staff.title")}</h2>
        <p className={styles.soft}>{t("landing.staff.text")}</p>
      </section>

      <footer className={styles.foot}>
        <a href="https://github.com/byzandome/tower">{t("landing.source")}</a>
      </footer>
    </div>
  );
}

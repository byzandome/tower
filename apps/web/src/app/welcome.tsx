import { signInPath, type translator } from "@tower/zone";
import { Figtree } from "next/font/google";
import styles from "./welcome.module.css";

const figtree = Figtree({ subsets: ["latin"] });

/** What a visitor sees before signing in. It looks like the Keycloak theme they go to next. */
export function Welcome({ t, failed }: { t: ReturnType<typeof translator>; failed: boolean }) {
  return (
    <div className={`${styles.wall} ${figtree.className}`}>
      <div className={styles.column}>
        <p className={styles.mark}>Tower</p>
        <div className={styles.card}>
          <h1>{t("home.welcome")}</h1>
          <p className={styles.soft}>{t("home.signed_out.subtitle")}</p>
          {failed && (
            <p role="alert" className={styles.alert}>
              {t("session.sign_in_failed")}
            </p>
          )}
          <a className={styles.button} href={signInPath("/")}>
            {t("session.sign_in")}
          </a>
          <p className={styles.hint}>{t("home.signed_out.new_here")}</p>
        </div>
      </div>
    </div>
  );
}

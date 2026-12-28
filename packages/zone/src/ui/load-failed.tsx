"use client";

import { translator } from "../translate.ts";
import styles from "./ui.module.css";

/** The body of an `error.tsx`. It only has the document to know the language. */
export function LoadFailed({ retry }: { retry: () => void }) {
  const spanish = typeof document !== "undefined" && document.documentElement.lang === "es";
  const t = translator(spanish ? "es" : "en");
  return (
    <div className={styles.group}>
      <h1>{t("common.error.title")}</h1>
      <p>{t("session.unavailable")}</p>
      <button type="button" className={styles.button} onClick={retry}>
        {t("common.error.retry")}
      </button>
    </div>
  );
}

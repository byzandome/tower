"use client";

import { reportError } from "@tower/observability/browser";
import { useEffect } from "react";
import { translator } from "../translate.ts";
import styles from "./ui.module.css";

/** The body of an `error.tsx`. It only has the document to know the language. */
export function LoadFailed({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    // With a `digest` it comes from the server, which already reported it.
    if (!error.digest) reportError(error);
  }, [error]);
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

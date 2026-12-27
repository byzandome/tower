"use client";

import { type Locale, translator } from "@tower/zone/translate";
import { useState } from "react";

type Step = "ready" | "sending" | "accepted" | "failed" | "unavailable";

/** A button, not an effect of opening the link: mail scanners open links too. */
export function AcceptInvitation({ token, locale }: { token: string; locale: Locale }) {
  const [step, setStep] = useState<Step>("ready");
  const t = translator(locale);

  async function accept() {
    setStep("sending");
    const response = await fetch("/api/invitations/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    }).catch(() => undefined);
    if (response?.ok) return setStep("accepted");
    setStep(!response || response.status >= 500 ? "unavailable" : "failed");
  }

  if (step === "accepted")
    return (
      <>
        <p role="status">{t("invitation.accepted")}</p>
        <a href="/">{t("invitation.continue")}</a>
      </>
    );
  return (
    <>
      {step === "failed" && <p role="alert">{t("invitation.failed")}</p>}
      {step === "unavailable" && <p role="alert">{t("session.unavailable")}</p>}
      <button type="button" disabled={step === "sending"} onClick={accept}>
        {t("invitation.accept")}
      </button>
    </>
  );
}

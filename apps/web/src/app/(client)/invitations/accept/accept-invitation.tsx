"use client";

import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { cn } from "cn";
import { type Locale, translator } from "@/shared/translate.ts";
import { signInAgain, styles } from "@/shared/ui";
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
    if (response?.status === 401) signInAgain();
    setStep(!response || response.status >= 500 ? "unavailable" : "failed");
  }

  if (step === "accepted")
    return (
      <>
        <p role="status" className={styles.done}>
          {t("invitation.accepted")}
        </p>
        <a className={cn(buttonVariants({ className: "justify-self-start" }))} href="/">
          {t("invitation.continue")}
        </a>
      </>
    );
  return (
    <>
      {step === "failed" && (
        <p role="alert" className={styles.alert}>
          {t("invitation.failed")}
        </p>
      )}
      {step === "unavailable" && (
        <p role="alert" className={styles.alert}>
          {t("session.unavailable")}
        </p>
      )}
      <Button className="justify-self-start" disabled={step === "sending"} onClick={accept}>
        {t("invitation.accept")}
      </Button>
    </>
  );
}

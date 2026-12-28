"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import styles from "./ui.module.css";

export interface FormMessages {
  done: string;
  invalid: string;
  conflict: string;
  forbidden: string;
  expired: string;
  unavailable: string;
}

/**
 * The fields as the JSON the API expects: `a.b` nests, `data-as` says what the text means, and an
 * empty optional field is left out. Disabled fields are not sent.
 */
function bodyOf(form: HTMLFormElement) {
  const body: Record<string, unknown> = {};
  for (const [name, raw] of new FormData(form)) {
    const text = typeof raw === "string" ? raw.trim() : "";
    // A name that starts with `_` only drives the form.
    if (!text || name.startsWith("_")) continue;
    const as = form.querySelector<HTMLElement>(`[name="${name}"]`)?.dataset.as;
    const value =
      as === "euros" ? Math.round(Number(text) * 100) : as === "number" ? Number(text) : text;
    const [group, key] = name.split(".") as [string, string?];
    if (key) body[group] = { ...(body[group] as object | undefined), [key]: value };
    else body[group] = value;
  }
  return body;
}

/** A form that sends JSON to the API through the shell and then shows the page as it is now. */
export function ApiForm(props: {
  method: "POST" | "PUT";
  action: string;
  submit: string;
  messages: FormMessages;
  /** Sent as it is, instead of any field. */
  body?: Record<string, unknown>;
  children?: ReactNode;
}) {
  const { messages } = props;
  const router = useRouter();
  const [state, setState] = useState<"ready" | "sending" | "done" | { error: string }>("ready");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setState("sending");
    const response = await fetch(`/api${props.action}`, {
      method: props.method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(props.body ?? bodyOf(form)),
    }).catch(() => undefined);
    if (response?.ok) {
      if (props.method === "POST") form.reset();
      setState("done");
      router.refresh();
      return;
    }
    const byStatus: Record<number, string> = {
      400: messages.invalid,
      401: messages.expired,
      403: messages.forbidden,
      409: messages.conflict,
    };
    setState({ error: byStatus[response?.status ?? 0] ?? messages.unavailable });
  }

  return (
    <form className={styles.form} onSubmit={send}>
      {props.children}
      {typeof state === "object" && (
        <p role="alert" className={styles.alert}>
          {state.error}
        </p>
      )}
      <button className={styles.button} disabled={state === "sending"}>
        {props.submit}
      </button>
      <p role="status" className={styles.done} hidden={state !== "done"}>
        {state === "done" && messages.done}
      </p>
    </form>
  );
}

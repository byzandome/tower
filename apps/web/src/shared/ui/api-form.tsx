"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import { signInAgain } from "../sign-in.ts";
import { FILE_FIELD, FILE_TYPES } from "./file-field.ts";
import styles from "./ui.module.css";

export interface FormMessages {
  done: string;
  invalid: string;
  conflict: string;
  forbidden: string;
  expired: string;
  unavailable: string;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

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
    const factor = { euros: 100, thousandths: 1_000 }[as ?? ""];
    const value = factor
      ? Math.round(Number(text) * factor)
      : as === "number"
        ? Number(text)
        : text;
    const [group, key] = name.split(".") as [string, string?];
    if (key) body[group] = { ...(body[group] as object | undefined), [key]: value };
    else body[group] = value;
  }
  return body;
}

/** A form that sends JSON to the API through our server and then shows the page as it is now. */
export function ApiForm(props: {
  method: "POST" | "PUT" | "DELETE";
  action: string;
  submit: string;
  messages: FormMessages;
  /** Sent as it is, instead of any field. */
  body?: Record<string, unknown>;
  /** For a form with a file, which goes to `document` under what was saved. */
  file?: { invalid: string; failed: string };
  children?: ReactNode;
}) {
  const { messages } = props;
  const router = useRouter();
  const [state, setState] = useState<"ready" | "sending" | "done" | { error: string }>("ready");

  async function upload(file: File, created?: { id: string }) {
    const saved = created ? `${props.action}/${created.id}` : props.action;
    const name = encodeURIComponent(file.name.slice(-200));
    const response = await fetch(`/api${saved}/document?name=${name}`, {
      method: "PUT",
      headers: { "content-type": file.type },
      body: file,
    }).catch(() => undefined);
    if (response?.status === 401) signInAgain();
    return Boolean(response?.ok);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const chosen = props.file && new FormData(form).get(FILE_FIELD);
    const file = chosen instanceof File && chosen.size > 0 ? chosen : undefined;
    if (file && (file.size > MAX_FILE_BYTES || !FILE_TYPES.includes(file.type))) {
      setState({ error: props.file!.invalid });
      return;
    }
    setState("sending");
    const response = await fetch(`/api${props.action}`, {
      method: props.method,
      headers: { "content-type": "application/json" },
      body: props.method === "DELETE" ? undefined : JSON.stringify(props.body ?? bodyOf(form)),
    }).catch(() => undefined);
    if (response?.ok) {
      const sent =
        !file || (await upload(file, props.method === "POST" ? await response.json() : undefined));
      if (props.method === "POST") form.reset();
      setState(sent ? "done" : { error: props.file!.failed });
      router.refresh();
      return;
    }
    if (response?.status === 401) signInAgain();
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

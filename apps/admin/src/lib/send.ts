import type { MessageKey } from "@tower/zone/translate";
import { formMessages, signInAgain, type T } from "@tower/zone/ui";

/** Sends a change to the API through the shell. Gives what went wrong, in words, or nothing. */
export async function send(
  t: T,
  method: "PATCH" | "POST" | "PUT",
  path: string,
  body: object,
  conflict?: MessageKey,
) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (response?.ok) return undefined;
  if (response?.status === 401) signInAgain();
  const messages = formMessages(t, conflict);
  const byStatus: Record<number, string> = {
    400: messages.invalid,
    401: messages.expired,
    403: messages.forbidden,
    409: messages.conflict,
  };
  return byStatus[response?.status ?? 0] ?? messages.unavailable;
}

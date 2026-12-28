import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { Locale } from "./translate.ts";

export { type Locale, type MessageKey, translator } from "./translate.ts";

export interface Person {
  id: string;
  name: string;
  email: string;
  locale: Locale | null;
}

export type Session =
  | { state: "signed-in"; person: Person }
  /** Signed in with an account that no Invitation has given access yet. */
  | { state: "no-person" }
  | { state: "signed-out" }
  | { state: "unavailable" };

/**
 * Calls the API from a zone's server, through the shell: zones hold no tokens, only pass on the
 * cookie of the visitor (ADR 0020). In the browser, call `/api/...` directly.
 */
export async function api(path: string, init: RequestInit = {}) {
  const visitor = await headers();
  const sent = new Headers(init.headers);
  for (const name of ["cookie", "accept-language", "user-agent", "x-forwarded-for"]) {
    const value = visitor.get(name);
    if (value) sent.set(name, value);
  }
  const shell = process.env.SHELL_URL ?? "http://localhost:3001";
  return fetch(`${shell}/api${path}`, { ...init, headers: sent, cache: "no-store" });
}

/** Who is visiting. Asked once per page, however many components need it. */
export const session = cache(async (): Promise<Session> => {
  const response = await api("/me").catch(() => undefined);
  if (response?.ok) return { state: "signed-in", person: (await response.json()) as Person };
  if (response?.status === 401) return { state: "signed-out" };
  if (response?.status === 403) return { state: "no-person" };
  return { state: "unavailable" };
});

/**
 * What the API answers to a page, which has no use for anything else: without a session the visitor
 * signs in and comes back to `returnTo`, and what they may not see is not there.
 */
export async function load<Data>(path: string, returnTo: string): Promise<Data> {
  const response = await api(path);
  if (response.ok) return (await response.json()) as Data;
  if (response.status === 401) redirect(signInPath(returnTo));
  if ([400, 403, 404].includes(response.status)) notFound();
  throw new Error(`The API answered ${response.status} to ${path}`);
}

export interface Organization {
  id: string;
  name: string;
  permissions: string[];
}

/** The language of the account; before signing in, the first one of the browser that Tower has. */
export async function localeOf(current: Session): Promise<Locale> {
  if (current.state === "signed-in" && current.person.locale) return current.person.locale;
  const wanted = (await headers()).get("accept-language") ?? "";
  return /\b(en|es)\b/i.exec(wanted)?.[1]?.toLowerCase() === "es" ? "es" : "en";
}

export const signInPath = (returnTo: string) =>
  `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

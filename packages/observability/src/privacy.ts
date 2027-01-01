import type { ErrorEvent } from "@sentry/core";
import { compiledFile } from "./source-maps.ts";

/** A query string, wherever it shows up: invitation tokens and searches travel in them. */
const QUERY = /\?[^\s"'`)]+/g;

export const withoutQuery = (text: string) => text.replace(QUERY, "");

/** Takes out of an event what can name a Person or carry a secret (ADR 0012). */
export function scrub(event: ErrorEvent): ErrorEvent {
  delete event.user;
  delete event.breadcrumbs;
  if (event.request) {
    const { url, headers } = event.request;
    const agent = headers?.["User-Agent"];
    event.request = {
      url: url && withoutQuery(url),
      headers: agent ? { "User-Agent": agent } : undefined,
    };
  }
  if (event.message) event.message = withoutQuery(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = withoutQuery(exception.value);
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = compiledFile(withoutQuery(frame.filename));
      if (frame.abs_path) frame.abs_path = compiledFile(withoutQuery(frame.abs_path));
    }
  }
  return event;
}

/** What every SDK starts with: errors only, and nothing about who caused them. */
export const privateOptions = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
  sendClientReports: false,
  beforeSend: scrub,
};

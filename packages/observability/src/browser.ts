import * as Sentry from "@sentry/browser";
import { privateOptions } from "./privacy.ts";

export interface BrowserErrorTracking {
  dsn: string;
  /** A path of our own domain that forwards to the DSN, past ad blockers and private hosts. */
  tunnel?: string;
  release?: string;
}

let started = false;

/** Once per page, however many times it is asked. */
export function startErrorTracking({ dsn, tunnel, release }: BrowserErrorTracking) {
  if (started) return;
  started = true;
  Sentry.init({
    dsn,
    tunnel,
    release,
    ...privateOptions,
    defaultIntegrations: false,
    integrations: [
      Sentry.globalHandlersIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      // The page and the browser; `scrub` keeps only those.
      Sentry.httpContextIntegration(),
    ],
  });
}

/** Does nothing until `startErrorTracking` runs. */
export function reportError(error: unknown) {
  Sentry.captureException(error);
}

import * as Sentry from "@sentry/bun";

/** The DSN with its host swapped, for when the server cannot send events to the one it was given. */
export function ingestDsn(dsn: string, host?: string): string {
  if (!host) return dsn;
  const url = new URL(dsn);
  url.host = host;
  return url.toString();
}

/**
 * Sends errors to anything that speaks the Sentry protocol, such as Temps. Errors only, and only
 * what is listed here: the default integrations also record requests, console lines and outgoing
 * calls, which carry personal data (ADR 0012).
 */
export function startErrorTracking(dsn: string) {
  Sentry.init({
    dsn,
    defaultIntegrations: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
      // `strict` still ends the process, as Bun does without a handler.
      Sentry.onUnhandledRejectionIntegration({ mode: "strict" }),
    ],
  });
}

/** Does nothing until `startErrorTracking` runs. */
export function reportError(error: unknown, source: string) {
  Sentry.captureException(error, { tags: { source } });
}

/** Sends what is still queued, before the process ends. */
export async function stopErrorTracking() {
  await Sentry.close(2000);
}

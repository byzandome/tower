import { StartErrorTracking } from "./start-error-tracking.tsx";

/**
 * In a layout, before the page: the browser learns where to send its errors from the server, at run
 * time and not at build. Nothing without `SENTRY_DSN`.
 */
export function ErrorTracking() {
  const { SENTRY_DSN: dsn, SENTRY_TUNNEL: tunnel, SENTRY_RELEASE: release } = process.env;
  if (!dsn) return null;
  return <StartErrorTracking dsn={dsn} tunnel={tunnel} release={release} />;
}

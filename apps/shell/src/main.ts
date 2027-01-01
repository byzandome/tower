import { ingestDsn, startErrorTracking, stopErrorTracking } from "@tower/observability/bun";
import { logInEntries } from "@tower/observability/log";
import { loadConfig } from "./config.ts";
import { serve } from "./server.ts";

if (process.env.NODE_ENV === "production") logInEntries();
const { SENTRY_DSN, SENTRY_INGEST_HOST } = process.env;
if (SENTRY_DSN) startErrorTracking(ingestDsn(SENTRY_DSN, SENTRY_INGEST_HOST));
const app = serve(loadConfig(process.env), {
  port: Number(process.env.PORT ?? 3001),
  development: process.env.NODE_ENV !== "production",
});
console.log(`Tower shell listening on ${app.url.href}`);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(
    signal,
    () =>
      void app
        .stop()
        .then(stopErrorTracking)
        .then(() => process.exit(0)),
  );

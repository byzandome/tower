import { startErrorTracking, stopErrorTracking } from "@tower/observability/bun";
import { logInEntries } from "@tower/observability/log";
import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

if (process.env.NODE_ENV === "production") logInEntries();
const env = loadEnv();
if (env.sentryDsn) startErrorTracking(env.sentryDsn);
const app = createApp({ env });
await app.init();
const server = app.listen(env.port);
console.log(`Tower API listening on ${server.url}`);

// Stop taking requests, then close the database pool, when the platform asks the process to stop.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app
      .close()
      .then(stopErrorTracking)
      .then(() => process.exit(0));
  });
}

import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";
import { startErrorTracking, stopErrorTracking } from "./observability/error-tracking.ts";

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

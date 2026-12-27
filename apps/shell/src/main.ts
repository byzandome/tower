import { loadConfig } from "./config.ts";
import { serve } from "./server.ts";

const app = serve(loadConfig(process.env), {
  port: Number(process.env.PORT ?? 3001),
  development: process.env.NODE_ENV !== "production",
});
console.log(`Tower shell listening on ${app.url.href}`);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => void app.stop().then(() => process.exit(0)));

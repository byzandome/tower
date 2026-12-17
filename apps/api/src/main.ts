import "reflect-metadata";
import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

const env = loadEnv();
const app = await createApp({ env });
await app.listen(env.port, "0.0.0.0");

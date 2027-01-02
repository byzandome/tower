import { logInEntries } from "@tower/observability/log";
import { loadConfig } from "./config.ts";
import { pinVisitorAddress } from "./visitor-address.ts";

/** What the server does once, before it answers anything. */
export function start() {
  if (process.env.NODE_ENV === "production") logInEntries();
  // Fails here on anything missing, and not when somebody tries to sign in.
  const config = loadConfig(process.env);
  if (!config.trustProxy) pinVisitorAddress();
}

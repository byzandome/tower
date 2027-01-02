import { loadConfig } from "./config.ts";
import { Gateway } from "./gateway.ts";

// Next.js builds pages and handlers apart, and reloads them in development: one pool of sessions.
const held = globalThis as { towerGateway?: Gateway };

/** The one of this process. Its configuration is read at the first use, not while building. */
export function gateway() {
  return (held.towerGateway ??= new Gateway(loadConfig(process.env)));
}

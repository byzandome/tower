// Entry point for `pnpm auth:schema` only: lets the Better Auth CLI read the config without a live database.
import { createAuth } from "./auth.ts";
import { createDb } from "../db/client.ts";
import { Messages } from "../messages/messages.ts";
import { LoggingPushProvider } from "../notifications/push-provider.ts";

const { db } = createDb("postgres://localhost/unused");
export const auth = createAuth({
  db,
  messages: new Messages(db, { send: async () => {} }, new LoggingPushProvider()),
  baseURL: "http://localhost:3000",
  secret: "schema-generation-only-secret-0000000000000000",
  trustedOrigins: [],
  passkeyRpId: "localhost",
});

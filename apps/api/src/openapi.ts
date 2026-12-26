import { writeFile } from "node:fs/promises";
import { createApp } from "./app.ts";

// Writes the OpenAPI document that packages/contracts turns into the TypeScript client.
const out = new URL("../../../packages/contracts/openapi.json", import.meta.url);

// The document does not depend on the environment, so placeholders are enough; no connection is opened.
const app = createApp({
  env: {
    port: 0,
    databaseUrl: "postgres://localhost/unused",
    accessPassSecret: "openapi-export-only-secret-000000000000000",
    oidcIssuer: "http://localhost:8080/realms/tower",
    oidcAudience: "tower-api",
    oidcJwksUri: "http://localhost:8080/realms/tower/protocol/openid-connect/certs",
    appUrl: "http://localhost:3002",
    smtpUrl: "smtp://localhost:1025",
    mailFrom: "Tower <no-reply@tower.localhost>",
    jobsEnabled: false,
    trustProxy: false,
  },
});
await writeFile(out, `${JSON.stringify(app.openApi(), null, 2)}\n`);
await app.close();

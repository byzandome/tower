import "reflect-metadata";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument, createApp } from "./app.ts";

// Writes the OpenAPI document that packages/contracts turns into the TypeScript client.
const out = fileURLToPath(new URL("../../../packages/contracts/openapi.json", import.meta.url));

// The document does not depend on the environment, so placeholders are enough; no connection is opened.
const app = await createApp({
  env: {
    port: 0,
    databaseUrl: "postgres://localhost/unused",
    authSecret: "openapi-export-only-secret-000000000000000",
    publicUrl: "http://localhost:3000",
    appUrl: "http://localhost:3002",
    webOrigins: [],
    smtpUrl: "smtp://localhost:1025",
    mailFrom: "Tower <no-reply@tower.localhost>",
    passkeyRpId: "localhost",
    jobsEnabled: false,
    trustProxy: false,
  },
});
await writeFile(out, `${JSON.stringify(buildOpenApiDocument(app), null, 2)}\n`);
await app.close();

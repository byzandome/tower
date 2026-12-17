import "reflect-metadata";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument, createApp } from "./app.js";

// Writes the OpenAPI document that packages/contracts turns into the TypeScript client.
const out = fileURLToPath(new URL("../../../packages/contracts/openapi.json", import.meta.url));

const app = await createApp();
await app.init();
await writeFile(out, `${JSON.stringify(buildOpenApiDocument(app), null, 2)}\n`);
await app.close();

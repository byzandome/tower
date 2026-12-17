import createClient from "openapi-fetch";
import type { paths } from "./schema.d.ts";

export type { components, paths } from "./schema.d.ts";

/** Typed client for the Tower API, generated from the API's OpenAPI document. */
export function createTowerClient(baseUrl: string) {
  return createClient<paths>({ baseUrl });
}

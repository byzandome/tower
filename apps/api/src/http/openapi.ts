import { z } from "zod";
import type { Route } from "./router.ts";

type Schema = Record<string, unknown>;

function jsonSchema(schema: z.ZodType): Schema {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, {
    io: "input",
    target: "openapi-3.0",
    unrepresentable: "any",
  }) as Schema;
  return rest;
}

/** The properties of an object schema as OpenAPI parameters, for `in: path` or `in: query`. */
function parameters(schema: z.ZodType | undefined, where: "path" | "query") {
  if (!schema) return [];
  const { properties = {}, required = [] } = jsonSchema(schema) as {
    properties?: Record<string, Schema>;
    required?: string[];
  };
  return Object.entries(properties).map(([name, property]) => ({
    name,
    in: where,
    required: where === "path" || required.includes(name),
    schema: property,
  }));
}

/** The OpenAPI document `packages/contracts` turns into the TypeScript client; built from the same schemas that validate requests. */
export function buildOpenApiDocument(routes: Route[]) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const { spec } of routes) {
    const path = spec.path.replace(/:(\w+)/g, "{$1}");
    const status = spec.status ?? (spec.method === "POST" ? 201 : 200);
    (paths[path] ??= {})[spec.method.toLowerCase()] = {
      ...(spec.summary ? { summary: spec.summary } : {}),
      parameters: [...parameters(spec.params, "path"), ...parameters(spec.query, "query")],
      ...(spec.body
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: jsonSchema(spec.body) } },
            },
          }
        : {}),
      ...(spec.upload
        ? {
            requestBody: {
              required: true,
              content: Object.fromEntries(
                spec.upload.map((type) => [type, { schema: { type: "string", format: "binary" } }]),
              ),
            },
          }
        : {}),
      responses: { [status]: { description: "" } },
    };
  }
  return {
    openapi: "3.0.0",
    info: { title: "Tower API", version: "0.0.0", description: "", contact: {} },
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
  };
}

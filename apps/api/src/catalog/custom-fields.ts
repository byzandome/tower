import { BadRequestException } from "../http/errors.ts";
import type { Executor } from "../db/client.ts";

/** Checks the values someone gave for a Service's custom fields: known keys, required, right type. */
export async function assertCustomFields(
  db: Executor,
  serviceId: string,
  values: Record<string, unknown>,
) {
  const defined = await db.orm.public.ServiceCustomFields.where({ serviceId }).all();
  const known = new Set(defined.map((f) => f.key));
  const unknown = Object.keys(values).filter((k) => !known.has(k));
  if (unknown.length > 0) throw new BadRequestException(`Unknown fields: ${unknown.join(", ")}`);
  for (const field of defined) {
    const value = values[field.key];
    if (value === undefined || value === null || value === "") {
      if (field.required) throw new BadRequestException(`${field.label} is required`);
      continue;
    }
    const ok =
      (field.type === "text" && typeof value === "string") ||
      (field.type === "number" && typeof value === "number" && Number.isFinite(value)) ||
      (field.type === "boolean" && typeof value === "boolean") ||
      (field.type === "select" && typeof value === "string" && field.options?.includes(value));
    if (!ok) throw new BadRequestException(`${field.label} is not valid`);
  }
}

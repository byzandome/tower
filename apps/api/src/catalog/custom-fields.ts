import { BadRequestException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { serviceCustomFields } from "../db/schema/index.ts";

/** Checks the values someone gave for a Service's custom fields: known keys, required, right type. */
export async function assertCustomFields(
  db: Pick<Database, "select">,
  serviceId: string,
  values: Record<string, unknown>,
) {
  const defined = await db
    .select()
    .from(serviceCustomFields)
    .where(eq(serviceCustomFields.serviceId, serviceId));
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

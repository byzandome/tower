import { z } from "zod";
import { isRealDay } from "../structure/time.ts";

/** Any 8-4-4-4-12 hex id, as Postgres accepts it; `z.uuid()` would also reject the nil and test ids. */
export const uuid = z.guid().meta({ format: "uuid" });

const ISO_8601 = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)?)?$/;

/** An ISO 8601 date or date-time, kept as the string the client sent. */
export const isoDate = z
  .string()
  .refine((value) => ISO_8601.test(value) && !Number.isNaN(Date.parse(value)), {
    message: "must be a valid ISO 8601 date string",
  });

/** A calendar day, without a time zone. */
export const day = z
  .string()
  .refine(isRealDay, { message: "must be a real day, YYYY-MM-DD" })
  .meta({ example: "2027-01-31" });

/** Whole euro cents. */
export const cents = z.int().min(0).max(1_000_000_000);

/** The `:organizationId` of routes scoped to an Organization (ADR 0003). */
export const organizationParams = z.object({ organizationId: uuid });

/** Organization scope plus one more id, named by `key`. */
export const organizationParamsWith = <K extends string>(key: K) =>
  z.object({ organizationId: uuid, [key]: uuid } as { organizationId: typeof uuid } & Record<
    K,
    typeof uuid
  >);

/** A query-string number: arrives as text, so it is converted before the range checks. */
export const queryInt = z.coerce.number().int();

/** A query-string boolean: only "true" and "false" are accepted. */
export const queryBoolean = z.enum(["true", "false"]).transform((value) => value === "true");

import { Prisma } from "./generated/client.ts";

const UNIQUE_VIOLATION = "P2002";

/** True when Postgres rejected a write because it would duplicate a unique key. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION;
}

/** PostgreSQL's code for a violated EXCLUDE constraint. */
const EXCLUSION_VIOLATION = "23P01";

/**
 * The SQLSTATE behind a Prisma error. Prisma reports violations it knows (unique, foreign key)
 * with its own codes; the others carry the database's code in the driver adapter's error.
 */
function sqlState(error: unknown): string | undefined {
  const meta = (error as { meta?: Record<string, unknown> })?.meta ?? {};
  const adapter = meta.driverAdapterError as
    | { cause?: { originalCode?: string; kind?: string } }
    | undefined;
  return (
    adapter?.cause?.originalCode ??
    (meta.code as string | undefined) ??
    (error as { cause?: { originalCode?: string; code?: string } })?.cause?.originalCode
  );
}

export const isExclusionViolation = (error: unknown) => sqlState(error) === EXCLUSION_VIOLATION;

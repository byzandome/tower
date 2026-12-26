/** PostgreSQL's code for a duplicate of a unique key. */
const UNIQUE_VIOLATION = "23505";

/** PostgreSQL's code for a violated EXCLUDE constraint. */
const EXCLUSION_VIOLATION = "23P01";

/** Prisma puts PostgreSQL's own code in `sqlState` on every error the database raised. */
const sqlState = (error: unknown) =>
  error instanceof Error && "sqlState" in error ? error.sqlState : undefined;

/** True when Postgres rejected a write because it would duplicate a unique key. */
export const isUniqueViolation = (error: unknown) => sqlState(error) === UNIQUE_VIOLATION;

export const isExclusionViolation = (error: unknown) => sqlState(error) === EXCLUSION_VIOLATION;

const UNIQUE_VIOLATION = "23505";

/** True when Postgres rejected a write because it would duplicate a unique key. */
export function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string }; code?: string }) ?? {};
  return (cause.cause?.code ?? cause.code) === UNIQUE_VIOLATION;
}

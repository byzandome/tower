import { createErrorReporter } from "@tower/observability/node";

let report: ReturnType<typeof createErrorReporter>;

/** Something the server needs did not work: said on the console and sent to error tracking. */
export function logFailure(message: string, error: unknown) {
  console.error(`${message}: ${String(error)}`);
  report ??= createErrorReporter();
  report?.(error, { source: "web" });
}

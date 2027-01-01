import { createErrorReporter } from "@tower/observability/node";
import type { Instrumentation } from "next";

let report: ReturnType<typeof createErrorReporter>;

/** The `instrumentation.ts` of a zone. */
export function register() {
  report = createErrorReporter();
}

/** Errors of pages rendered on the server. The route is the file's, never the address visited. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  report?.(error, { method: request.method, route: context.routePath });
};

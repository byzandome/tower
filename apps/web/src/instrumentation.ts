import { createErrorReporter } from "@tower/observability/node";
import type { Instrumentation } from "next";

let report: ReturnType<typeof createErrorReporter>;

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("./server/start.ts")).start();
  report = createErrorReporter();
}

/** Errors of pages rendered on the server. The route is the file's, never the address visited. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  report?.(error, { method: request.method, route: context.routePath });
};

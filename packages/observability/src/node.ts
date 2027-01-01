import { createStackParser, createTransport, linkedErrorsIntegration } from "@sentry/core";
import { nodeStackLineParser, ServerRuntimeClient } from "@sentry/core/server";
import { ingestDsn } from "./dsn.ts";
import { privateOptions } from "./privacy.ts";

/**
 * Error tracking for the Node.js server of a zone. It is the bare client of the SDK: `@sentry/node`
 * takes about 45 MB of memory, more than the zones can spare, and this takes about a quarter.
 */
export function createErrorReporter(env: Record<string, string | undefined> = process.env) {
  if (!env.SENTRY_DSN) return undefined;
  const client = new ServerRuntimeClient({
    ...privateOptions,
    dsn: ingestDsn(env.SENTRY_DSN, env.SENTRY_INGEST_HOST),
    release: env.SENTRY_RELEASE,
    platform: "node",
    integrations: [linkedErrorsIntegration()],
    stackParser: createStackParser(nodeStackLineParser()),
    transport: (options) =>
      createTransport(options, async ({ body }) => {
        const response = await fetch(options.url, {
          method: "POST",
          body: body as string | Uint8Array<ArrayBuffer>,
        });
        return { statusCode: response.status };
      }),
  });
  client.init();
  return (error: unknown, tags: Record<string, string>) => {
    client.captureException(error, { captureContext: { tags } });
  };
}

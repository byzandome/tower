import {
  type Attributes,
  context,
  diag,
  DiagLogLevel,
  propagation,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  type ReadableSpan,
  type Sampler,
  SamplingDecision,
  type SpanExporter,
  TracerProvider,
} from "@opentelemetry/sdk-trace";

/** What a span may say. Anything else, such as the address visited, may name a Person (ADR 0012). */
const ALLOWED = [
  "error.type",
  "http.method",
  "http.route",
  "http.status_code",
  "next.route",
  "next.rsc",
  "next.span_type",
];

export function scrubSpan(span: ReadableSpan): ReadableSpan {
  const attributes: Attributes = {};
  for (const key of ALLOWED)
    if (span.attributes[key] !== undefined) attributes[key] = span.attributes[key];
  let name = span.name;
  let code = span.status.code;
  // Next.js names its spans after routes, but an outgoing call after its whole address.
  if (span.attributes["next.span_type"] === "AppRender.fetch") {
    name = `fetch ${String(attributes["http.method"])}`;
    // The API answers 401 to whoever has not signed in, and the page goes on.
    if (String(attributes["http.status_code"]) === "401") {
      code = SpanStatusCode.UNSET;
      delete attributes["error.type"];
    }
  } else if (span.attributes["next.span_type"] === undefined) name = "span";
  return {
    name,
    kind: span.kind,
    spanContext: () => span.spanContext(),
    parentSpanContext: span.parentSpanContext,
    startTime: span.startTime,
    endTime: span.endTime,
    duration: span.duration,
    ended: span.ended,
    // The message of an error and its events carry whatever the code was handling.
    status: { code },
    attributes,
    events: [],
    links: [],
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  };
}

/** Every trace but those of the health check, which would be most of them. */
export function skipHealthChecks(): Sampler {
  const others = new ParentBasedSampler({ root: new AlwaysOnSampler() });
  return {
    shouldSample: (...args) =>
      args[4]["http.target"] === "/health"
        ? { decision: SamplingDecision.NOT_RECORD }
        : others.shouldSample(...args),
    toString: () => "SkipHealthChecks",
  };
}

const scrubbed = (exporter: SpanExporter): SpanExporter => ({
  export: (spans, done) => exporter.export(spans.map(scrubSpan), done),
  shutdown: () => exporter.shutdown(),
  forceFlush: () => exporter.forceFlush?.() ?? Promise.resolve(),
});

/**
 * Sends the traces of the server over OTLP, configured by the standard `OTEL_*` variables, which
 * Temps sets in every deployment. Next.js makes the spans once a provider is registered.
 */
export function startTracing(env: Record<string, string | undefined> = process.env) {
  if (!env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  // An export that fails is silent otherwise.
  const say = (message: string, ...parts: unknown[]) => console.error(message, ...parts);
  const quiet = () => {};
  diag.setLogger(
    { error: say, warn: quiet, info: quiet, debug: quiet, verbose: quiet },
    DiagLogLevel.ERROR,
  );
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      "service.name": env.OTEL_SERVICE_NAME ?? "web",
      "service.version": env.OTEL_SERVICE_VERSION,
    }),
    sampler: skipHealthChecks(),
    spanProcessors: [new BatchSpanProcessor({ exporter: scrubbed(new OTLPTraceExporter()) })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
  return provider;
}

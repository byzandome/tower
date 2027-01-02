import { describe, expect, test } from "bun:test";
import { ROOT_CONTEXT, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { type ReadableSpan, SamplingDecision } from "@opentelemetry/sdk-trace";
import { scrubSpan, skipHealthChecks } from "./tracing.ts";

const span = (name: string, attributes: ReadableSpan["attributes"]) =>
  ({
    name,
    attributes,
    status: { code: SpanStatusCode.ERROR, message: "ana@example.com not found" },
    events: [{ name: "exception" }],
    links: [],
  }) as unknown as ReadableSpan;

describe("scrubSpan", () => {
  test("keeps the route and drops the address visited and the error", () => {
    const sent = scrubSpan(
      span("GET /invitations/accept", {
        "next.span_type": "BaseServer.handleRequest",
        "http.route": "/invitations/accept",
        "http.target": "/invitations/accept?token=secret",
      }),
    );
    expect(sent.name).toBe("GET /invitations/accept");
    expect(sent.attributes).toEqual({
      "next.span_type": "BaseServer.handleRequest",
      "http.route": "/invitations/accept",
    });
    expect(sent.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(sent.events).toEqual([]);
  });

  test("does not name an outgoing call after its address", () => {
    const sent = scrubSpan(
      span("fetch GET https://api/persons?email=ana@example.com", {
        "next.span_type": "AppRender.fetch",
      }),
    );
    expect(sent.name).toBe("span");
  });
});

test("health checks are not traced", () => {
  const decide = (target: string) =>
    skipHealthChecks().shouldSample(
      ROOT_CONTEXT,
      "0".repeat(32),
      "GET",
      SpanKind.SERVER,
      { "http.target": target },
      [],
    ).decision;
  expect(decide("/health")).toBe(SamplingDecision.NOT_RECORD);
  expect(decide("/leases")).toBe(SamplingDecision.RECORD_AND_SAMPLED);
});

import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { ReplayTraceRecorder } from "../../agent/trace/trace-recorder.js";
import {
  attachOtelTraceSink,
  getProcessOtelExporter,
  resetProcessOtelExporterForTests
} from "./otel-attach.js";
import { parseOtelKeyValueList, resolveOtelExportConfig } from "./otel-config.js";
import { OtlpHttpJsonExporter } from "./otlp-exporter.js";

interface Captured {
  url: string;
  headers: IncomingHttpHeaders;
  body: any;
}

const servers: Server[] = [];
afterEach(async () => {
  resetProcessOtelExporterForTests();
  vi.unstubAllGlobals();
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

async function collector(): Promise<{ endpoint: string; requests: Captured[] }> {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({
        url: req.url ?? "",
        headers: req.headers,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8"))
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { endpoint: `http://127.0.0.1:${port}`, requests };
}

function recorder(): ReplayTraceRecorder {
  const dir = makeTempDirSync("mokun-otel-");
  return new ReplayTraceRecorder(path.join(dir, "trace.jsonl"), { sessionId: "sess-1" });
}

/** One submit: two turns, one tool call, a provider error, then finish. */
function recordSubmit(trace: ReplayTraceRecorder): void {
  trace.record({ type: "context", submitId: "sub-1", model: "qwen3.6-35b" });
  trace.record({
    type: "provider_finish",
    submitId: "sub-1",
    finishReason: "tool_calls",
    model: "qwen3.6-35b",
    durationMs: 1200,
    usage: { promptTokens: 900, completionTokens: 40, cachedTokens: 800, costUsd: 0.0021 }
  });
  trace.record({
    type: "tool_call",
    submitId: "sub-1",
    callId: "call-1",
    toolName: "workspace_read",
    rawArguments: '{"path":"src/secret-plan.ts","token":"sk-abcdefghijklmnopqrstuv"}',
    mode: "pure"
  });
  trace.record({
    type: "tool_result",
    callId: "call-1",
    toolName: "workspace_read",
    output: "export const plan = 'private body';",
    outputHash: "h"
  });
  trace.record({ type: "context", submitId: "sub-1", model: "qwen3.6-35b" });
  trace.record({
    type: "provider_error",
    submitId: "sub-1",
    error: "HTTP 500 upstream",
    model: "qwen3.6-35b",
    durationMs: 50
  });
  trace.record({ type: "run_finish", submitId: "sub-1", outcome: "failed" });
}

function attr(attributes: Array<{ key: string; value: Record<string, unknown> }>, key: string) {
  const hit = attributes.find((a) => a.key === key);
  return hit ? Object.values(hit.value)[0] : undefined;
}

describe("OTel export config", () => {
  it("is off without an endpoint and when the SDK is disabled", () => {
    expect(resolveOtelExportConfig({})).toBeNull();
    expect(
      resolveOtelExportConfig({
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://x:4318",
        OTEL_SDK_DISABLED: "true"
      })
    ).toBeNull();
    expect(resolveOtelExportConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: "not a url" })).toBeNull();
  });

  it("derives per-signal URLs, headers and resource attributes", () => {
    const config = resolveOtelExportConfig({
      OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.example.com/base/",
      OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer%20abc,x-team=core",
      OTEL_METRICS_EXPORTER: "none",
      OTEL_RESOURCE_ATTRIBUTES: "deployment.environment=dev"
    });
    expect(config).toMatchObject({
      tracesUrl: "https://otel.example.com/base/v1/traces",
      metricsUrl: null,
      tracesHeaders: { authorization: "Bearer abc", "x-team": "core" },
      serviceName: "mokun",
      resourceAttributes: { "deployment.environment": "dev" },
      logContent: false
    });
    expect(parseOtelKeyValueList("a=1, b = two ,bad,=x")).toEqual({ a: "1", b: "two" });
  });
});

describe("OTel trace sink", () => {
  it("sends nothing and attaches nothing when no endpoint is configured", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(getProcessOtelExporter({})).toBeNull();
    const trace = recorder();
    expect(attachOtelTraceSink(trace, { sessionId: "sess-1" })).toBe(false);
    recordSubmit(trace);
    await trace.flush();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("exports submit → turn → provider/tool spans and delta counters as OTLP JSON", async () => {
    const { endpoint, requests } = await collector();
    const config = resolveOtelExportConfig({
      OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
      OTEL_EXPORTER_OTLP_HEADERS: "x-api-key=k1"
    })!;
    const exporter = new OtlpHttpJsonExporter(config);
    const trace = recorder();
    expect(
      attachOtelTraceSink(trace, { sessionId: "sess-1", serviceVersion: "1.2.3", exporter })
    ).toBe(true);
    recordSubmit(trace);
    await trace.flush();
    await exporter.flush();

    const traces = requests.find((r) => r.url === "/v1/traces")!;
    const metrics = requests.find((r) => r.url === "/v1/metrics")!;
    expect(traces.headers["x-api-key"]).toBe("k1");
    expect(traces.headers["content-type"]).toBe("application/json");

    const resourceSpans = traces.body.resourceSpans;
    expect(resourceSpans).toHaveLength(1);
    const resource = resourceSpans[0].resource.attributes;
    expect(attr(resource, "service.name")).toBe("mokun");
    expect(attr(resource, "service.version")).toBe("1.2.3");
    expect(attr(resource, "session.id")).toBe("sess-1");

    const spans: any[] = resourceSpans[0].scopeSpans[0].spans;
    const byName = (name: string) => spans.filter((s) => s.name === name);
    const [submit] = byName("mokun.submit");
    const turns = byName("mokun.turn");
    const [tool] = byName("tool workspace_read");
    const chats = byName("chat qwen3.6-35b");
    expect(submit).toBeDefined();
    expect(turns).toHaveLength(2);
    expect(chats).toHaveLength(2);
    for (const span of spans) {
      expect(span.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(span.traceId).toBe(submit.traceId);
      expect(span.spanId).toMatch(/^[0-9a-f]{16}$/);
      expect(span.startTimeUnixNano).toMatch(/^\d+$/);
      expect(BigInt(span.endTimeUnixNano)).toBeGreaterThanOrEqual(BigInt(span.startTimeUnixNano));
    }
    expect(submit.parentSpanId).toBeUndefined();
    expect(submit.status).toMatchObject({ code: 2 });
    expect(attr(submit.attributes, "mokun.outcome")).toBe("failed");
    expect(turns.every((t) => t.parentSpanId === submit.spanId)).toBe(true);
    expect(tool.parentSpanId).toBe(turns[0].spanId);
    expect(chats[0].kind).toBe(3);
    expect(attr(chats[0].attributes, "gen_ai.usage.input_tokens")).toBe("900");
    expect(attr(chats[0].attributes, "gen_ai.usage.output_tokens")).toBe("40");
    expect(attr(chats[0].attributes, "mokun.cost_usd")).toBe(0.0021);
    expect(BigInt(chats[0].endTimeUnixNano) - BigInt(chats[0].startTimeUnixNano)).toBe(
      1_200_000_000n
    );
    expect(chats[1].status).toMatchObject({ code: 2, message: "HTTP 500 upstream" });

    // No content by default: no arguments/output text anywhere on the wire.
    const wire = JSON.stringify(traces.body);
    expect(wire).not.toContain("secret-plan");
    expect(wire).not.toContain("private body");
    expect(attr(tool.attributes, "mokun.tool.output_bytes")).toBe("35");

    const metricList: any[] = metrics.body.resourceMetrics[0].scopeMetrics[0].metrics;
    const tokenMetric = metricList.find((m) => m.name === "mokun.token.usage");
    expect(tokenMetric.sum).toMatchObject({ aggregationTemporality: 1, isMonotonic: true });
    const input = tokenMetric.sum.dataPoints.find(
      (p: any) => attr(p.attributes, "type") === "input"
    );
    expect(input.asInt).toBe("900");
    const cost = metricList.find((m) => m.name === "mokun.cost.usage");
    expect(cost.sum.dataPoints[0].asDouble).toBe(0.0021);
    const tools = metricList.find((m) => m.name === "mokun.tool.calls");
    expect(tools.sum.dataPoints[0].asInt).toBe("1");
    const requestsMetric = metricList.find((m) => m.name === "mokun.provider.requests");
    expect(requestsMetric.sum.dataPoints).toHaveLength(2);
  });

  it("exports redacted tool content only with OTEL_LOG_USER_PROMPTS=1", async () => {
    const { endpoint, requests } = await collector();
    const exporter = new OtlpHttpJsonExporter(
      resolveOtelExportConfig({
        OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
        OTEL_LOG_USER_PROMPTS: "1",
        OTEL_METRICS_EXPORTER: "none"
      })!
    );
    const trace = recorder();
    attachOtelTraceSink(trace, { sessionId: "sess-1", exporter });
    recordSubmit(trace);
    await trace.flush();
    await exporter.flush();
    expect(requests.map((r) => r.url)).toEqual(["/v1/traces"]);
    const wire = JSON.stringify(requests[0]!.body);
    expect(wire).toContain("secret-plan");
    expect(wire).toContain("private body");
    expect(wire).not.toContain("sk-abcdefghijklmnopqrstuv");
  });

  it("drops on a full queue and on a dead collector without throwing", async () => {
    const exporter = new OtlpHttpJsonExporter(
      resolveOtelExportConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:1" })!,
      { maxQueuedSpans: 2, requestTimeoutMs: 500 }
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const span = {
      resource: { "service.name": "mokun" },
      traceId: "0".repeat(32),
      spanId: "1".repeat(16),
      name: "s",
      kind: 1 as const,
      startMs: 1,
      endMs: 2,
      attributes: {}
    };
    for (let i = 0; i < 5; i++) exporter.enqueueSpan(span);
    expect(exporter.dropped).toBe(3);
    await expect(exporter.flush()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("[otel] export dropped"));
    warn.mockRestore();
  });
});

/**
 * Batching OTLP/HTTP JSON exporter (traces + delta-sum metrics), no SDK.
 *
 * Non-blocking by construction: producers only append to bounded in-memory
 * buffers; a timer (unref'd) or an explicit nudge posts batches in the
 * background. A full queue drops the newest span, a failed POST drops its
 * batch — telemetry never retries into the agent loop or holds the process.
 *
 * Wire shape follows the OTLP JSON mapping: hex trace/span ids, nanosecond
 * timestamps and int64 values as decimal strings, `resourceSpans` /
 * `resourceMetrics` grouped by resource (one per Mokun session).
 */

import type { OtelExportConfig } from "./otel-config.js";
import { failOpenBounds, withLearnedRequest } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Prior and floor of the learned `otlp:export` deadline (a collector on the same LAN or a remote one).
 * @provenance prior
 */
const EXPORT_PRIOR_MS = 10_000;

export type OtelAttributeValue = string | number | boolean;
export type OtelAttributes = Record<string, OtelAttributeValue | undefined>;

export interface OtelSpanInput {
  /** Resource key — spans of one session share one resource. */
  resource: OtelAttributes;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  /** 1 internal, 2 server, 3 client. */
  kind: 1 | 2 | 3;
  startMs: number;
  endMs: number;
  attributes: OtelAttributes;
  status?: { code: 1 | 2; message?: string };
}

export interface OtelCounterInput {
  resource: OtelAttributes;
  name: string;
  unit: string;
  description: string;
  value: number;
  attributes: OtelAttributes;
  /** Integer counters encode `asInt`; cost is a double. */
  valueType: "int" | "double";
}

export interface OtlpExporterOptions {
  fetchImpl?: typeof fetch;
  maxQueuedSpans?: number;
  maxBatchSpans?: number;
  requestTimeoutMs?: number;
  /** Wall clock for metric windows (tests). */
  now?: () => number;
}

interface CounterCell {
  resource: OtelAttributes;
  name: string;
  unit: string;
  description: string;
  valueType: "int" | "double";
  attributes: OtelAttributes;
  value: number;
}

const SCOPE = { name: "mokun", version: "1" };

export function encodeOtelAttributes(attributes: OtelAttributes): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const [key, raw] of Object.entries(attributes)) {
    if (raw === undefined) continue;
    let encoded: Record<string, unknown>;
    if (typeof raw === "boolean") encoded = { boolValue: raw };
    else if (typeof raw === "number") {
      if (!Number.isFinite(raw)) continue;
      encoded = Number.isInteger(raw) ? { intValue: String(raw) } : { doubleValue: raw };
    } else encoded = { stringValue: raw };
    out.push({ key, value: encoded });
  }
  return out;
}

function nanos(ms: number): string {
  return `${BigInt(Math.max(0, Math.round(ms)))}000000`;
}

function resourceKey(resource: OtelAttributes): string {
  return JSON.stringify(Object.entries(resource).sort(([a], [b]) => a.localeCompare(b)));
}

function groupByResource<T extends { resource: OtelAttributes }>(
  rows: readonly T[]
): Array<{ resource: OtelAttributes; rows: T[] }> {
  const groups = new Map<string, { resource: OtelAttributes; rows: T[] }>();
  for (const row of rows) {
    const key = resourceKey(row.resource);
    const group = groups.get(key) ?? { resource: row.resource, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class OtlpHttpJsonExporter {
  private spans: OtelSpanInput[] = [];
  private readonly counters = new Map<string, CounterCell>();
  private windowStartMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private droppedSpans = 0;
  private lastFailureLogMs = 0;
  private readonly fetchImpl: typeof fetch;
  private readonly maxQueuedSpans: number;
  private readonly maxBatchSpans: number;
  /** The user's own timeout; absent, the export deadline is learned. */
  private readonly requestTimeoutMs: number | undefined;
  private readonly now: () => number;

  constructor(
    readonly config: OtelExportConfig,
    options: OtlpExporterOptions = {}
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxQueuedSpans = options.maxQueuedSpans ?? 2048;
    this.maxBatchSpans = options.maxBatchSpans ?? 512;
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.now = options.now ?? Date.now;
    this.windowStartMs = this.now();
  }

  /** Spans dropped because the queue was full (diagnostics). */
  get dropped(): number {
    return this.droppedSpans;
  }

  enqueueSpan(span: OtelSpanInput): void {
    if (!this.config.tracesUrl) return;
    if (this.spans.length >= this.maxQueuedSpans) {
      this.droppedSpans++;
      return;
    }
    this.spans.push(span);
    if (this.spans.length >= this.maxBatchSpans) this.nudge();
    else this.schedule();
  }

  addCounter(input: OtelCounterInput): void {
    if (!this.config.metricsUrl || !Number.isFinite(input.value) || input.value <= 0) return;
    const key = `${input.name}\0${resourceKey(input.resource)}\0${resourceKey(input.attributes)}`;
    const cell = this.counters.get(key);
    if (cell) cell.value += input.value;
    else this.counters.set(key, { ...input });
    this.schedule();
  }

  /** Start a background export now; never awaited by producers. */
  nudge(): void {
    void this.flush();
  }

  /** Export everything queued. Resolves when posted or dropped; never rejects. */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    while (this.inFlight) await this.inFlight;
    if (this.spans.length === 0 && this.counters.size === 0) return;
    this.inFlight = this.exportOnce().finally(() => {
      this.inFlight = null;
    });
    await this.inFlight;
    if (this.spans.length > 0) this.schedule();
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.nudge();
    }, this.config.scheduleDelayMs);
    this.timer.unref?.();
  }

  private async exportOnce(): Promise<void> {
    const batch = this.spans.splice(0, this.maxBatchSpans);
    const cells = [...this.counters.values()];
    this.counters.clear();
    const windowStart = this.windowStartMs;
    const windowEnd = this.now();
    this.windowStartMs = windowEnd;
    const posts: Array<Promise<void>> = [];
    if (batch.length > 0 && this.config.tracesUrl) {
      posts.push(this.post(this.config.tracesUrl, this.config.tracesHeaders, encodeTraces(batch)));
    }
    if (cells.length > 0 && this.config.metricsUrl) {
      posts.push(
        this.post(
          this.config.metricsUrl,
          this.config.metricsHeaders,
          encodeMetrics(cells, windowStart, windowEnd)
        )
      );
    }
    await Promise.all(posts);
  }

  private async post(url: string, headers: Record<string, string>, body: unknown): Promise<void> {
    try {
      const response = await withLearnedRequest(
        opClass("otlp", "export"),
        failOpenBounds(EXPORT_PRIOR_MS),
        async (deadlineMs) => {
          const posted = await this.fetchImpl(url, {
            method: "POST",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(deadlineMs)
          });
          // Drain so keep-alive sockets are reused; the body is not needed.
          await posted.arrayBuffer().catch((error: unknown) => {
            noteSuppressedError("otlp-exporter.post", error, "probe");
            return undefined;
          });
          return posted;
        },
        this.requestTimeoutMs
      );
      if (!response.ok) this.logFailure(`${url} → HTTP ${response.status}`);
    } catch (error) {
      this.logFailure(`${url} → ${unknownErrorMessage(error)}`);
    }
  }

  private logFailure(message: string): void {
    const now = this.now();
    if (now - this.lastFailureLogMs < 60_000) return;
    this.lastFailureLogMs = now;
    console.warn(`[otel] export dropped: ${message}`);
  }
}

export function encodeTraces(spans: readonly OtelSpanInput[]): unknown {
  return {
    resourceSpans: groupByResource(spans).map(({ resource, rows }) => ({
      resource: { attributes: encodeOtelAttributes(resource) },
      scopeSpans: [
        {
          scope: SCOPE,
          spans: rows.map((span) => ({
            traceId: span.traceId,
            spanId: span.spanId,
            ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
            name: span.name,
            kind: span.kind,
            startTimeUnixNano: nanos(span.startMs),
            endTimeUnixNano: nanos(Math.max(span.endMs, span.startMs)),
            attributes: encodeOtelAttributes(span.attributes),
            status: span.status
              ? {
                  code: span.status.code,
                  ...(span.status.message ? { message: span.status.message } : {})
                }
              : { code: 0 }
          }))
        }
      ]
    }))
  };
}

function encodeMetrics(cells: readonly CounterCell[], startMs: number, endMs: number): unknown {
  return {
    resourceMetrics: groupByResource(cells).map(({ resource, rows }) => {
      const byName = new Map<string, CounterCell[]>();
      for (const cell of rows) byName.set(cell.name, [...(byName.get(cell.name) ?? []), cell]);
      return {
        resource: { attributes: encodeOtelAttributes(resource) },
        scopeMetrics: [
          {
            scope: SCOPE,
            metrics: [...byName.values()].map((group) => ({
              name: group[0]!.name,
              unit: group[0]!.unit,
              description: group[0]!.description,
              sum: {
                aggregationTemporality: 1,
                isMonotonic: true,
                dataPoints: group.map((cell) => ({
                  attributes: encodeOtelAttributes(cell.attributes),
                  startTimeUnixNano: nanos(startMs),
                  timeUnixNano: nanos(endMs),
                  ...(cell.valueType === "int"
                    ? { asInt: String(Math.round(cell.value)) }
                    : { asDouble: cell.value })
                }))
              }
            }))
          }
        ]
      };
    })
  };
}

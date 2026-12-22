/**
 * OpenTelemetry export configuration — standard OTEL_* environment variables
 * only. Unset endpoint (or `OTEL_SDK_DISABLED=true`) means no exporter and no
 * network at all.
 *
 *  - `OTEL_EXPORTER_OTLP_ENDPOINT` — base URL; `/v1/traces` and `/v1/metrics` are appended
 *  - `OTEL_EXPORTER_OTLP_{TRACES,METRICS}_ENDPOINT` — full per-signal URL (wins)
 *  - `OTEL_EXPORTER_OTLP_HEADERS` (+ per-signal `_TRACES_HEADERS` / `_METRICS_HEADERS`) — `k=v,k2=v2`
 *  - `OTEL_TRACES_EXPORTER=none` / `OTEL_METRICS_EXPORTER=none` — drop one signal
 *  - `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES` — resource overrides
 *  - `OTEL_BSP_SCHEDULE_DELAY` — batch flush delay in ms (default 5000)
 *  - `OTEL_LOG_USER_PROMPTS=1` — also export tool arguments/output (redacted,
 *    truncated). Off by default: spans carry counts, names and timings only.
 *
 * Only OTLP/HTTP with JSON bodies is spoken (zero dependencies); a collector's
 * HTTP receiver (port 4318) accepts it whatever `OTEL_EXPORTER_OTLP_PROTOCOL` says.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

export interface OtelExportConfig {
  tracesUrl: string | null;
  metricsUrl: string | null;
  tracesHeaders: Record<string, string>;
  metricsHeaders: Record<string, string>;
  serviceName: string;
  /** Extra resource attributes from `OTEL_RESOURCE_ATTRIBUTES`. */
  resourceAttributes: Record<string, string>;
  /** Export tool arguments / output text (`OTEL_LOG_USER_PROMPTS=1`). */
  logContent: boolean;
  scheduleDelayMs: number;
}

type Env = Readonly<Record<string, string | undefined>>;

function value(env: Env, key: string): string | undefined {
  const raw = env[key]?.trim();
  return raw ? raw : undefined;
}

function isTrue(raw: string | undefined): boolean {
  return raw === "1" || raw?.toLowerCase() === "true";
}

/** W3C-baggage-style `k=v,k2=v2` list with percent-encoded values. */
export function parseOtelKeyValueList(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    let val = part.slice(eq + 1).trim();
    try {
      val = decodeURIComponent(val);
    } catch {
      // A literal `%` that is not an escape: keep the value as written.
      val = part.slice(eq + 1).trim();
    }
    if (key) out[key] = val;
  }
  return out;
}

function httpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch (error) {
    noteSuppressedError("otel-config.httpUrl", error, "probe");
    return null;
  }
}

function signalUrl(
  env: Env,
  signal: "TRACES" | "METRICS",
  base: string | undefined
): string | null {
  const exporter = value(env, `OTEL_${signal}_EXPORTER`);
  if (exporter && exporter.toLowerCase() === "none") return null;
  const explicit = httpUrl(value(env, `OTEL_EXPORTER_OTLP_${signal}_ENDPOINT`));
  if (explicit) return explicit;
  if (!base) return null;
  const root = httpUrl(base);
  if (!root) return null;
  return `${trimTrailing(root, "/")}/v1/${signal.toLowerCase()}`;
}

export function resolveOtelExportConfig(env: Env = process.env): OtelExportConfig | null {
  if (isTrue(value(env, "OTEL_SDK_DISABLED"))) return null;
  const base = value(env, "OTEL_EXPORTER_OTLP_ENDPOINT");
  const tracesUrl = signalUrl(env, "TRACES", base);
  const metricsUrl = signalUrl(env, "METRICS", base);
  if (!tracesUrl && !metricsUrl) return null;
  const shared = parseOtelKeyValueList(value(env, "OTEL_EXPORTER_OTLP_HEADERS"));
  const delay = Number(value(env, "OTEL_BSP_SCHEDULE_DELAY"));
  return {
    tracesUrl,
    metricsUrl,
    tracesHeaders: {
      ...shared,
      ...parseOtelKeyValueList(value(env, "OTEL_EXPORTER_OTLP_TRACES_HEADERS"))
    },
    metricsHeaders: {
      ...shared,
      ...parseOtelKeyValueList(value(env, "OTEL_EXPORTER_OTLP_METRICS_HEADERS"))
    },
    serviceName: value(env, "OTEL_SERVICE_NAME") ?? "mokun",
    resourceAttributes: parseOtelKeyValueList(value(env, "OTEL_RESOURCE_ATTRIBUTES")),
    logContent: isTrue(value(env, "OTEL_LOG_USER_PROMPTS")),
    scheduleDelayMs: Number.isFinite(delay) && delay > 0 ? Math.min(delay, 60_000) : 5_000
  };
}

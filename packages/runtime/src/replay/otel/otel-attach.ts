/**
 * Composition-root entry: attach the OTLP sink to a session's trace recorder
 * when the user configured an exporter endpoint. One exporter (one batch queue)
 * per process; one sink per session recorder.
 */

import type { ReplayTraceRecorder } from "../../agent/trace/trace-recorder.js";
import { resolveOtelExportConfig } from "./otel-config.js";
import { OtelTraceSink } from "./otel-trace-sink.js";
import { OtlpHttpJsonExporter } from "./otlp-exporter.js";

let processExporter: OtlpHttpJsonExporter | null | undefined;

/** The process exporter, or null when no OTLP endpoint is configured (no network). */
export function getProcessOtelExporter(
  env: Readonly<Record<string, string | undefined>> = process.env
): OtlpHttpJsonExporter | null {
  if (processExporter !== undefined) return processExporter;
  const config = resolveOtelExportConfig(env);
  processExporter = config ? new OtlpHttpJsonExporter(config) : null;
  if (processExporter) {
    const exporter = processExporter;
    // Last batch on a clean exit; the export timer itself never holds the process.
    process.once("beforeExit", () => exporter.nudge());
  }
  return processExporter;
}

/** Test hook: forget the cached process exporter. */
export function resetProcessOtelExporterForTests(): void {
  processExporter = undefined;
}

/** Returns true when spans/metrics for this session will be exported. */
export function attachOtelTraceSink(
  recorder: ReplayTraceRecorder,
  options: {
    sessionId: string;
    serviceVersion?: string;
    exporter?: OtlpHttpJsonExporter | null;
  }
): boolean {
  const exporter = options.exporter === undefined ? getProcessOtelExporter() : options.exporter;
  if (!exporter) return false;
  recorder.addSink(
    new OtelTraceSink(exporter, {
      sessionId: options.sessionId,
      replayTraceId: recorder.traceId,
      ...(options.serviceVersion ? { serviceVersion: options.serviceVersion } : {})
    })
  );
  return true;
}

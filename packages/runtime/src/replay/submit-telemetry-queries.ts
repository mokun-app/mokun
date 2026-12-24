/**
 * Jq/sqlite query helpers for submit telemetry (documented in Code-Mode-Parity-Plan).
 */

import { loadReplayTrace } from "./trace-loader.js";
import { aggregateSubmitTelemetry } from "../agent/trace/submit-telemetry.js";
import type { SubmitTelemetrySummary } from "../agent/trace/submit-telemetry.js";
import type { ReplaySubmitTelemetryEventV1, ReplayTraceEventV1 } from "../agent/trace/types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Load trace file and return the stamped submit_telemetry row if present. */
export async function readSubmitTelemetryFromTrace(
  tracePath: string
): Promise<SubmitTelemetrySummary | undefined> {
  const events = await loadReplayTrace(tracePath);
  const stamped = events.find(
    (event): event is ReplaySubmitTelemetryEventV1 => event.type === "submit_telemetry"
  );
  if (stamped) return stamped.summary;
  return aggregateSubmitTelemetry(events);
}

/** Aggregate all submit_telemetry rows from a JSONL runtime log export. */
export function aggregateSubmitTelemetryFromLogLines(
  lines: readonly string[]
): SubmitTelemetrySummary[] {
  const summaries: SubmitTelemetrySummary[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const event = JSON.parse(trimmed) as ReplayTraceEventV1;
      if (event.type === "submit_telemetry") {
        summaries.push(event.summary);
      }
    } catch (error) {
      // skip non-JSON log lines
      noteSuppressedError(
        "submit-telemetry-queries.aggregateSubmitTelemetryFromLogLines",
        error,
        "probe"
      );
    }
  }
  return summaries;
}

/** Documented jq recipes. */
export const PARITY_JQ_RECIPES = {
  submitTelemetryRows: 'select(.type=="submit_telemetry") | {submitId, summary: .summary}',
  guardFires:
    'select(.type=="policy_decision" and .layer=="guard" and (.decision=="steer" or .decision=="block" or .decision=="nudge" or .decision=="recoverable_block")) | {guardId, decision, toolName}',
  permissionPrompts:
    'select(.type=="policy_decision" and .layer=="permission" and (.decision=="ask" or .decision=="await_authorization"))',
  toolSurfaceGrow:
    '[.[] | select(.type=="context") | .toolSchemaHash] | unique | length as $u | if $u > 1 then $u - 1 else 0 end',
  recoveryEventsByKind: 'select(.type=="recovery") | {kind: .event.kind, allowed: .event.allowed}',
  designMoments:
    'select(.type=="design_moment") | {moment, variant, outcome, servingClass, durationMs}'
} as const;

export const PARITY_SQLITE_TRACE_SCHEMA = `
-- Import trace JSONL into SQLite for ad-hoc queries:
--   sqlite3 /tmp/trace.db
--   .mode json
--   .import --csv trace.jsonl events
-- Or use jq -c to flatten first. Example after jq extract:
SELECT json_extract(line, '$.summary.guardInterventions') AS guards,
       json_extract(line, '$.summary.steeringTokensWritten') AS steering_tokens_written,
       json_extract(line, '$.summary.contextTokensWritten') AS context_tokens_written
  FROM submit_telemetry_rows;
`.trim();

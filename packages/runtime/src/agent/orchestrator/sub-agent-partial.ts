/**
 * Sub-agent result outcome classification.
 *
 * One plane for completed / partial / failed — GUI status, parent spawn-turn
 * nudges, and result compaction all read this. Never free-text-match "error"
 * or "failed" in summaries (false positives on "no page errors", "failed only
 * because…").
 *
 * Partial = run incompleteness (max turns, abort, cancel). Parent-facing
 * result-text capping is NOT partial — that is a display budget, not a
 * failed/incomplete run.
 */

/** Characters of the raw tail to inspect for abort / max-turn markers. */
export const SUBAGENT_PARTIAL_TAIL_WINDOW = 2_000;

export type SubAgentResultOutcome = "completed" | "partial" | "failed";

/** Harness failure markers written by SubAgentHandler / spawn rejections. */
const FAILED_MARKER_RE = /\[sub-agent \S+ failed\]/i;
const SPAWN_ERROR_RE = /^\[error\]\s*(?:spawn_subagent|Invalid spawn_subagent)/im;
/** A run the session loop itself ended on a provider/stream failure. */
const RUN_ERROR_RE = /^<error>\s*\nSubagent \S+ failed:/;

/**
 * Run-incompleteness markers only. Do NOT include "output truncated" /
 * "result text capped" — those are parent display budgets after a finished run.
 */
const PARTIAL_MARKER_RE =
  /\[(?:Reached maximum turn limit|sub-agent aborted|sub-agent cancelled)\b/i;
const PARTIAL_BARE_RE = /Reached maximum turn limit/i;
/** Already labeled by the handler / compactor — honor on re-classify. */
const PARTIAL_LABEL_RE = /returned partial or interrupted result/i;

/** True when the harness marked this spawn as a hard failure. */
export function isSubAgentResultFailed(rawResult: string): boolean {
  return (
    FAILED_MARKER_RE.test(rawResult) ||
    SPAWN_ERROR_RE.test(rawResult) ||
    RUN_ERROR_RE.test(rawResult)
  );
}

/** True when the raw result indicates a partial/aborted run (not display capping). */
export function isSubAgentResultPartial(rawResult: string): boolean {
  if (PARTIAL_LABEL_RE.test(rawResult)) return true;
  const tail = rawResult.slice(Math.max(0, rawResult.length - SUBAGENT_PARTIAL_TAIL_WINDOW));
  return PARTIAL_MARKER_RE.test(tail) || PARTIAL_BARE_RE.test(tail);
}

/** Single classifier for GUI, spawn-turn, and compaction headers. */
export function classifySubAgentResult(rawResult: string): SubAgentResultOutcome {
  if (isSubAgentResultFailed(rawResult)) return "failed";
  if (isSubAgentResultPartial(rawResult)) return "partial";
  return "completed";
}

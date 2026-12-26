/**
 * Sub-agent result outcome: completed / partial / failed, for the GUI status,
 * the parent spawn-turn nudges and the report header. It is read from the run's
 * structured end (`stoppedBy`), never from the report text, which a later pass
 * replaces, an output cap cuts and a merge note extends.
 *
 * Partial = run incompleteness (a spent budget, the turn limit, cancel).
 * Parent-facing result-text capping is NOT partial — that is a display budget.
 */

import type { SubAgentRunResult } from "../sub-agent/types.js";

export type SubAgentResultOutcome = "completed" | "partial" | "failed";

export function subAgentOutcome(
  result: Pick<SubAgentRunResult, "stoppedBy" | "completedNaturally">
): SubAgentResultOutcome {
  if (!result.stoppedBy) return "completed";
  // An error an earlier pass of the run recovered from leaves it partial.
  return result.stoppedBy === "error" && !result.completedNaturally ? "failed" : "partial";
}

/** The outcome of several reports handed over as one. */
export function worstOutcome(
  outcomes: ReadonlyArray<SubAgentResultOutcome | undefined>
): SubAgentResultOutcome {
  if (outcomes.includes("failed")) return "failed";
  return outcomes.includes("partial") ? "partial" : "completed";
}

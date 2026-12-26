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

const OUTCOME_HEADERS: Record<SubAgentResultOutcome, string> = {
  completed: "[sub-agent completed]",
  partial: "[sub-agent returned partial or interrupted result - verify before relying on it]",
  failed: "[sub-agent failed]"
};

/** The header of a text that states no report header of its own. */
export function outcomeHeader(outcome: SubAgentResultOutcome): string {
  return OUTCOME_HEADERS[outcome];
}

/**
 * `text` of several reports as one. The parent history keeps the first header
 * line only, so a first report that reads better than the worst gets the worst
 * one's header in front.
 */
export function headedByWorst(
  text: string,
  first: SubAgentResultOutcome | undefined,
  worst: SubAgentResultOutcome
): string {
  if (worst === "completed" || first === worst) return text;
  return `${outcomeHeader(worst)}\n\n${text}`;
}

/** The outcome of several reports handed over as one. */
export function worstOutcome(
  outcomes: ReadonlyArray<SubAgentResultOutcome | undefined>
): SubAgentResultOutcome {
  if (outcomes.includes("failed")) return "failed";
  return outcomes.includes("partial") ? "partial" : "completed";
}

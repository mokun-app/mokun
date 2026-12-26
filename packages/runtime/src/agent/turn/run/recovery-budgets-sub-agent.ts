/**
 * The budgets only a sub-agent run spends, part of `RECOVERY_BUDGETS`. A run
 * counts them on an engine of its own (`RunRecovery`), so the "submit" of an
 * attempt is that run. Incidents it shares with the main loop at the main
 * loop's limit have no entry here: `malformedToolJson` (refused output and
 * unrepairable arguments), `truncatedWrite` (re-asks of a turn whose call the
 * output limit cut) and `refusedBatch` (turns refused as a whole).
 */

import type { BudgetDeclaration } from "./recovery-budgets.js";

export const SUB_AGENT_RECOVERY_BUDGETS = {
  /**
   * Thinking-only turns in a row. Limit: the window of
   * `resolveReasoningOnlyRetryLimits`, without the main loop's ceiling.
   */
  subAgentReasoningOnly: {
    budgetKey: "sub_agent:reasoning_only",
    limitFrom: "servingClass",
    refundedBySubAgent: "toolTurn"
  },
  /** Empty responses in a row. @provenance cap */
  subAgentEmptyResponse: {
    budgetKey: "sub_agent:empty_response",
    limit: 2,
    refundedBySubAgent: "toolTurn"
  },
  /** All-failed tool turns in a row that are re-asked; the next one ends the run. @provenance cap */
  subAgentFailedTurns: {
    budgetKey: "sub_agent:failed_turns",
    limit: 2,
    refundedBySubAgent: "workingBatch"
  },
  /**
   * Read-only turns in a row at which a general sub-agent is told to act, and
   * on every further one. Limit: `resolveSubAgentExploreBudget`.
   */
  subAgentExploreOnly: {
    budgetKey: "sub_agent:explore_only",
    limitFrom: "servingClass",
    refundedBySubAgent: "actingTurn"
  },
  /**
   * A fresh general sub-agent that answers in prose instead of acting. The
   * limit is also the window: only that many first turns are re-asked.
   * @provenance cap
   */
  subAgentNarratedPlan: { budgetKey: "sub_agent:narrated_plan", limit: 2 },
  /**
   * `SubagentStop` hook rounds of one run that may send it back to work; a hook
   * that blocks in a later round is not handed to the run.
   * @provenance cap
   */
  subAgentStopHook: { budgetKey: "sub_agent:stop_hook", limit: 3 }
} as const satisfies Record<string, BudgetDeclaration>;

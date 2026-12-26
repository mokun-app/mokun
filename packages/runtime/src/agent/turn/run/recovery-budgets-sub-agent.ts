/**
 * The budgets only a sub-agent run spends, part of `RECOVERY_BUDGETS`. A run
 * counts them on an engine of its own (`RunRecovery`), so the "submit" of an
 * attempt is that run. Incidents counted by the main loop's rule have no entry
 * here: `truncatedWrite` (a call the output limit cut, a cut write that cannot
 * run) and `refusedBatch` (turns refused as a whole).
 */

import type { BudgetDeclaration } from "./recovery-budgets.js";

/** `malformedCallLimit` is the limit of the main loop's `malformedToolJson`. */
export const subAgentRecoveryBudgets = (malformedCallLimit: number) =>
  ({
    /**
     * Refused model output and unrepairable arguments without a working batch
     * between them: one budget, so alternating between the two cannot loop. The
     * ceiling, never given back, keeps the ratio of `truncatedWrite` (three
     * times the limit) and bounds a run that alternates with working batches.
     * Both numbers follow the main loop's.
     * @provenance derived
     */
    subAgentMalformedCall: {
      budgetKey: "sub_agent:malformed_call",
      limit: malformedCallLimit,
      ceiling: { budgetKey: "sub_agent:malformed_call:ceiling", limit: malformedCallLimit * 3 },
      refundedBySubAgent: "executedBatch"
    },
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
    /**
     * Tool turns in a row in which no call succeeded that are re-asked; the next
     * one ends the run.
     * @provenance cap
     */
    subAgentFailedTurns: {
      budgetKey: "sub_agent:failed_turns",
      limit: 2,
      refundedBySubAgent: "executedBatch"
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
  }) as const satisfies Record<string, BudgetDeclaration>;

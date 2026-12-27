/** The one status an agent row shows, ranked from everything the runtime knows of the agent. */

import type { AgentRowStatus } from "../../display-catalog/agent-diagnostic-text-types.js";
import type { AgentRunStatus } from "./run-policy.js";
import type { AgentTrustState } from "./agent-trust.js";

export interface AgentRowFacts {
  /** A run of the agent waits on the user. */
  waiting: boolean;
  trust: AgentTrustState | undefined;
  /** The agent's own pause or the global one. */
  paused: boolean;
  /** Preflight problems of the current definition. */
  problemCount: number;
  lastRunStatus: AgentRunStatus | undefined;
}

/**
 * Waiting on the user, then consent, then pause (a failed last run outranks it:
 * the switch already says paused), then a broken configuration, then the last run.
 */
export function agentRowStatus(facts: AgentRowFacts): AgentRowStatus {
  if (facts.waiting) return "waiting";
  if (facts.trust !== undefined && facts.trust !== "trusted") return "needs_trust";
  if (facts.paused) return facts.lastRunStatus === "failed" ? "failed" : "paused";
  if (facts.problemCount > 0) return "needs_fix";
  switch (facts.lastRunStatus) {
    case "waiting":
    case "running":
    case "completed":
    case "failed":
    case "cancelled":
      return facts.lastRunStatus;
    // Skipped and blocked records are occurrences that never ran, not a "last run".
    default:
      return "idle";
  }
}

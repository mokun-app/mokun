/**
 * The session's sub-agents (`collectSubAgentRuns`), recomputed only when the
 * transcript or the live roster changes — the inspector, the chat Overview and
 * the desk pet's cups all read the same projection.
 */

import { useMemo } from "react";
import { collectSubAgentRuns, type SubAgentRun } from "../../domain/sub-agent-runs.js";
import { readActiveSubAgents } from "../../domain/sub-agents.js";

export function useSubAgentRuns(messages: unknown, rosterRaw: unknown): SubAgentRun[] {
  return useMemo(
    () => collectSubAgentRuns(messages, readActiveSubAgents(rosterRaw), Date.now()),
    [messages, rosterRaw]
  );
}

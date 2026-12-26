/**
 * Pure state reducers for the sub-agent roster (`AgentState.activeSubAgents`).
 */

import type { AgentState, SubAgentInfo } from "../../contracts/agent-state.js";

export function addSubAgentState(
  prev: AgentState,
  info: Omit<SubAgentInfo, "status"> & { status?: SubAgentInfo["status"] }
): AgentState {
  const existing = prev.activeSubAgents.find((a) => a.id === info.id);
  if (existing) {
    return {
      ...prev,
      activeSubAgents: prev.activeSubAgents.map((a) => (a.id === info.id ? { ...a, ...info } : a))
    };
  }
  return {
    ...prev,
    activeSubAgents: [...prev.activeSubAgents, { ...info, status: info.status ?? "pending" }]
  };
}

export function updateSubAgentStatusState(
  prev: AgentState,
  id: string,
  status: SubAgentInfo["status"]
): AgentState {
  return {
    ...prev,
    activeSubAgents: prev.activeSubAgents.map((a) => (a.id === id ? { ...a, status } : a))
  };
}

/** `undefined` clears the roster's `currentAction` (run finished). */
export function updateSubAgentCurrentActionState(
  prev: AgentState,
  id: string,
  currentAction: string | undefined
): AgentState {
  return {
    ...prev,
    activeSubAgents: prev.activeSubAgents.map((a) => {
      if (a.id !== id) return a;
      if (currentAction !== undefined) return { ...a, currentAction };
      const { currentAction: _cleared, ...rest } = a;
      return rest;
    })
  };
}

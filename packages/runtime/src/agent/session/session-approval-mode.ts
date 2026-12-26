import type { ApprovalMode } from "../../permissions/approval-mode.js";
import type { AgentStore } from "../store/agent-store.js";
import { stripPlanApprovalMarkersState } from "../store/agent-store-assistant-reducers.js";

/**
 * Switch one chat's approval mode. Leaving plan answers any pending plan card:
 * the marker dies with the mode; picking plan again keeps a card still waiting.
 */
export function setSessionApprovalMode(store: AgentStore, mode: ApprovalMode): void {
  store.setState((prev) => ({
    ...(mode === "plan" ? prev : stripPlanApprovalMarkersState(prev)),
    approvalMode: mode
  }));
}

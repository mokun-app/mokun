/**
 * Companion pet mood — the one owner of "what is the agent doing right now"
 * as a single presentation scalar for the optional desk pet
 * (`AppSettings.companionPetEnabled`). Clients animate this value; they never
 * re-derive it from `generationPhase` / `activeTool` / streaming bodies.
 *
 * Transient beats (the "done" celebration, dozing off after a quiet spell) are
 * client animation timing on top of mood transitions, not wire state.
 */

import type { AgentState } from "../../contracts/agent-state.js";

export type CompanionMood = "idle" | "thinking" | "working" | "writing" | "waiting" | "failed";

export type CompanionMoodInput = Pick<
  AgentState,
  "generating" | "generationPhase" | "activeTool" | "streamingText"
> &
  Partial<Pick<AgentState, "activeSubAgents">>;

export function resolveCompanionMood(state: CompanionMoodInput): CompanionMood {
  switch (state.generationPhase) {
    case "awaiting_permission":
    case "awaiting_input":
      return "waiting";
    case "failed":
      return "failed";
    case "idle":
    case "stopped":
      return state.generating ? "thinking" : "idle";
    case "compacting":
      return "working";
    case "working":
    case "waiting_provider":
      break;
  }
  if (state.activeTool) return "working";
  if (state.activeSubAgents?.some((agent) => agent.status === "running")) return "working";
  if (state.streamingText && state.streamingText.length > 0) return "writing";
  return "thinking";
}

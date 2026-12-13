/** Scalar groups of the state snapshot that are decided in the runtime, so no client carries its own cut-offs. */

import type { AgentState } from "../agent/agent-store-types.js";
import { contextUsageLevel } from "../agent/context-budget-advisor.js";
import type { StateSnapshot } from "./state-broadcaster.js";

/** The context-window scalars; the level is decided here so no client carries its own cut-offs. */
export function contextWindowScalars(
  state: AgentState
): Pick<
  StateSnapshot,
  "contextTokens" | "maxContextTokens" | "contextWindowSource" | "contextUsageLevel"
> {
  return {
    contextTokens: state.contextTokens,
    maxContextTokens: state.maxContextTokens,
    contextWindowSource: state.contextWindowSource,
    contextUsageLevel: contextUsageLevel(state.contextTokens, state.maxContextTokens)
  };
}

/** The failed/stopped outcome scalars; a failure kind outlives its phase in the store, not on the wire. */
export function generationOutcomeScalars(
  state: AgentState
): Pick<StateSnapshot, "generationPhase" | "generationNotice" | "generationFailureKind"> {
  return {
    generationPhase: state.generationPhase,
    generationNotice: state.generationNotice,
    generationFailureKind:
      state.generationPhase === "failed" ? state.generationFailureKind : undefined
  };
}

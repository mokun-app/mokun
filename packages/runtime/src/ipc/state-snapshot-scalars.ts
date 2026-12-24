/** Scalar groups of the state snapshot that are decided in the runtime, so no client carries its own cut-offs. */

import type { AgentState } from "../agent/store/agent-store-types.js";
import { contextUsageLevel } from "../agent/context-budget-advisor.js";
import type { ShownGenerationPhase } from "../agent/generation-phase.js";
import type { LocalEngineStatus } from "../local-engine/local-library-types.js";
import { LOCAL_ENGINE_PROVIDER_ID } from "../local-engine/local-engine-settings.js";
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

/** A run that waits for Mokun's own engine says so: a large model takes a while to load. */
function shownPhase(
  state: AgentState,
  engine: LocalEngineStatus | undefined
): ShownGenerationPhase {
  const phase = state.generationPhase;
  const asksEngine =
    (phase === "working" || phase === "waiting_provider") &&
    state.activeProvider === LOCAL_ENGINE_PROVIDER_ID &&
    state.activeModel === engine?.model;
  if (!asksEngine) return phase;
  if (engine?.phase === "loading") return "loading_model";
  return engine?.phase === "waiting" ? "waiting_for_model" : phase;
}

/** The phase and the failed/stopped outcome scalars; a failure kind outlives its phase in the store, not on the wire. */
export function generationOutcomeScalars(
  state: AgentState,
  engine?: LocalEngineStatus
): Pick<StateSnapshot, "generationPhase" | "generationNotice" | "generationFailureKind"> {
  return {
    generationPhase: shownPhase(state, engine),
    generationNotice: state.generationNotice,
    generationFailureKind:
      state.generationPhase === "failed" ? state.generationFailureKind : undefined
  };
}

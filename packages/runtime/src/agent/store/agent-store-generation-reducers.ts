/**
 * Pure state reducers for the generation lifecycle: live telemetry, the
 * outcome of a run, suspended phases and the compaction activity.
 */

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { ProviderFailureKind } from "../../provider/provider-error-copy.js";
import { settleTodosAtRunEnd } from "./agent-store-reducers.js";
import type { AgentState, GenerationPhase } from "../../contracts/agent-state.js";

export function setTelemetryState(
  prev: AgentState,
  progress?: number,
  tps?: number,
  completionTokensDelta?: number,
  completionTokensExact?: number
): AgentState {
  const nextProgress = progress !== undefined ? progress : prev.promptProgress;
  let generationPhase = prev.generationPhase;
  if (prev.generating && nextProgress !== undefined) {
    if (nextProgress >= 0 && nextProgress < 1) {
      generationPhase = "waiting_provider";
    } else if (generationPhase === "waiting_provider") {
      generationPhase = "working";
    }
  }
  return {
    ...prev,
    promptProgress: nextProgress,
    tokensPerSecond: tps !== undefined ? tps : prev.tokensPerSecond,
    completionTokens:
      completionTokensExact !== undefined
        ? completionTokensExact // final usage chunk — use exact value
        : completionTokensDelta !== undefined
          ? prev.completionTokens + completionTokensDelta // live delta
          : prev.completionTokens,
    generationPhase
  };
}

export function setGenerationOutcomeState(
  prev: AgentState,
  phase: GenerationPhase,
  notice?: string,
  failureKind?: ProviderFailureKind,
  noticePhrase?: DisplayPhrase
): AgentState {
  return {
    ...prev,
    generating: false,
    streamingText: null,
    streamingReasoning: null,
    activeTool: null,
    activeToolCallId: null,
    toolCallRecords: [],
    isLoading: false,
    generationPhase: phase,
    generationNotice: notice,
    generationNoticePhrase: noticePhrase,
    generationFailureKind: failureKind,
    todos: settleTodosAtRunEnd(prev.todos),
    lastRunOutcome:
      phase === "failed" ? "failed" : phase === "stopped" ? "cancelled" : prev.lastRunOutcome
  };
}

export function setSuspendedGenerationPhaseState(
  prev: AgentState,
  phase: "awaiting_permission" | "awaiting_input" | "working"
): AgentState {
  return {
    ...prev,
    generationPhase: phase,
    generating: true,
    ...(phase === "working" ? {} : { promptProgress: undefined })
  };
}

/**
 * Context-bridge / history compaction in flight. Keeps generating=true and
 * does not clear streaming chrome (unlike status:"thinking").
 */
export function setCompactingActivityState(prev: AgentState, active: boolean): AgentState {
  if (active) {
    if (prev.generationPhase === "compacting" && prev.generating) return prev;
    return {
      ...prev,
      generating: true,
      generationPhase: "compacting",
      promptProgress: undefined
    };
  }
  if (prev.generationPhase !== "compacting") return prev;
  return {
    ...prev,
    generationPhase: "working"
  };
}

/**
 * Pure state-transition helpers for the tool-call lifecycle log
 * and observability counters on `AgentStore`. Split out from `agent-store.ts`
 * so the store class stays a thin façade over these behaviors.
 */
import type { AgentState } from "../../contracts/agent-state.js";
import type { ToolCallTransition } from "../tool-call-record.js";
import { applyToolCallTransition, projectToolCallTransitions } from "../tool-call-record.js";
import {
  applyPolicyDecisionToObservability,
  applyRecoveryToObservability,
  applyToolOutcomeToObservability
} from "../harness-observability.js";
import type { RecoveryEvent } from "../orchestrator/recovery/recovery-engine.js";
import type { GuardDecision } from "../policy/types.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";

export function applyToolCallLifecycleState(
  prev: AgentState,
  transition: ToolCallTransition
): AgentState {
  const map = new Map(prev.toolCallRecords.map((record) => [record.id, record]));
  const next = applyToolCallTransition(map, transition);
  return {
    ...prev,
    toolCallLifecycleLog: [...prev.toolCallLifecycleLog, transition],
    toolCallRecords: [...next.values()].sort((left, right) => left.createdAt - right.createdAt)
  };
}

/**
 * Clear the live projection only. The append-only lifecycle log is kept so a
 * crash-style map loss can be rebuilt via {@link reprojectToolCallRecordsState}.
 */
export function clearToolCallRecordsState(prev: AgentState): AgentState {
  return prev.toolCallRecords.length === 0 ? prev : { ...prev, toolCallRecords: [] };
}

/** Rebuild {@link AgentState.toolCallRecords} from the session lifecycle log. */
export function reprojectToolCallRecordsState(prev: AgentState): AgentState {
  return { ...prev, toolCallRecords: projectToolCallTransitions(prev.toolCallLifecycleLog) };
}

/** Drop the append-only log (session end / switch). Does not touch messages. */
export function clearToolCallLifecycleLogState(prev: AgentState): AgentState {
  return prev.toolCallLifecycleLog.length === 0 && prev.toolCallRecords.length === 0
    ? prev
    : { ...prev, toolCallLifecycleLog: [], toolCallRecords: [] };
}

export function recordHarnessRecoveryState(prev: AgentState, event: RecoveryEvent): AgentState {
  const update = applyRecoveryToObservability(prev.harnessObservability, event);
  return {
    ...prev,
    harnessObservability: update.observability,
    ...(update.inlineNotice
      ? {
          harnessInlineNotice: update.inlineNotice,
          harnessInlineNoticePhrase: update.inlineNoticePhrase
        }
      : {})
  };
}

export function recordHarnessPolicyDecisionState(
  prev: AgentState,
  decision: GuardDecision
): AgentState {
  const update = applyPolicyDecisionToObservability(prev.harnessObservability, decision);
  return {
    ...prev,
    harnessObservability: update.observability,
    ...(update.inlineNotice
      ? {
          harnessInlineNotice: update.inlineNotice,
          harnessInlineNoticePhrase: update.inlineNoticePhrase
        }
      : {})
  };
}

export function recordHarnessToolOutcomeState(
  prev: AgentState,
  outcome: ToolOutcomePresentation
): AgentState {
  return {
    ...prev,
    harnessObservability: applyToolOutcomeToObservability(prev.harnessObservability, outcome)
  };
}

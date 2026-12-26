/**
 * Turn spine transitions, permission suspend/resume, and provenance near-miss tracing.
 * Opening a submit lives in `reset-submit-scoped-state.ts` (`beginSubmit`), the
 * single per-submit reset owner.
 */

import type { RunHandleState } from "./host-run-state.js";
import type { SubmitCounterState } from "./host-submit-counters-state.js";
import type { TurnPhase } from "./turn-state-machine.js";
import type { RecoveryEngine } from "../turn/run/recovery-engine.js";
import type { PromptStabilityMonitor } from "./prompt-stability.js";
import type { SubmitInputState } from "./host-submit-input-state.js";
import type { TurnStateMachine } from "./turn-state-machine.js";
import type { AgentOrchestratorConfig } from "./types.js";

export interface SpineFacadeHost {
  readonly turnState: TurnStateMachine;
  readonly recoveryEngine: RecoveryEngine;
  readonly promptStability: PromptStabilityMonitor;
  readonly run: Pick<RunHandleState, "activeRecoverySubmitId" | "adoptRecoverySubmitId">;
  readonly submitInput: Pick<SubmitInputState, "traceSubmitId">;
  readonly submitCounters: SubmitCounterState;
  readonly traceRecorder: AgentOrchestratorConfig["traceRecorder"];
  /** Parallel permission prompts — a Set, not a single id. */
  pendingPermissionCallIds: Set<string>;
  transitionTurn(phase: TurnPhase, reason?: string): void;
}

export function transitionTurn(
  host: Pick<SpineFacadeHost, "turnState">,
  phase: TurnPhase,
  reason?: string
): void {
  host.turnState.transition(phase, reason);
}

export function recordProvenanceNearMiss(
  host: Pick<SpineFacadeHost, "submitCounters" | "submitInput" | "traceRecorder">,
  toolName: string,
  score: number,
  sourceProvenanceClass: import("../provenance/types.js").ProvenanceClass
): void {
  if (host.submitCounters.provenanceNearMissCount >= 8) return;
  host.submitCounters.countProvenanceNearMiss();
  host.traceRecorder?.record({
    type: "policy_decision",
    submitId: host.submitInput.traceSubmitId,
    callId: `provenance-near-miss-${host.submitCounters.provenanceNearMissCount}`,
    toolName,
    layer: "guard",
    decision: "warn",
    guardId: "untrusted_content_in_high_risk_action",
    subject: "provenance_near_miss",
    reason: `score=${score.toFixed(3)}`,
    artifactId: "provenance_near_miss",
    sourceProvenanceClass
  });
}

export function suspendForPermission(host: SpineFacadeHost, toolCallId: string): void {
  host.pendingPermissionCallIds.add(toolCallId);
  transitionTurn(host, "awaiting_permission", `permission:${toolCallId}`);
}

/** The permission middleware's notices that a call waits for, or got, its answer. */
export function permissionSpineHooks(host: SpineFacadeHost): {
  onSuspend: (toolCallId: string) => void;
  onResume: (toolCallId: string) => void;
} {
  return {
    onSuspend: (id) => suspendForPermission(host, id),
    onResume: (id) => resumeFromPermission(host, id)
  };
}

export function resumeFromPermission(host: SpineFacadeHost, toolCallId: string): void {
  if (!host.pendingPermissionCallIds.delete(toolCallId)) return;
  // The turn is only running again once EVERY prompt is answered.
  if (host.pendingPermissionCallIds.size > 0) return;
  if (host.turnState.current === "awaiting_permission") {
    transitionTurn(host, "executing", `permission_resolved:${toolCallId}`);
  }
}

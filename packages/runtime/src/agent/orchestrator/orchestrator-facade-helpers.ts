/**
 * Consolidated façade helpers for `AgentOrchestrator` — loop limits, cancel,
 * warm surface, signals, todo tail, artifact recovery,
 * hierarchy, and loop accessors.
 */

import { killInFlightShellTasksOwnedBy } from "../../tools/shell/shell-task-registry.js";
import type { ToolRegistry } from "../tool-registry.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import { renderDerivedContextNotices } from "../../provider/history-message-sanitizer.js";
import type { RunHandleState } from "./host-run-state.js";
import type { SubmitCounterState } from "./host-submit-counters-state.js";
import type { ToolSurfaceStateHost } from "./host-tool-surface-state.js";
import type { TurnPhase } from "./turn-state-machine.js";
import type { TurnStateMachine } from "./turn-state-machine.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { buildTodoTailReminder } from "../turn/history/todo-tail-reminder.js";
import type { AgentOrchestratorConfig } from "./types.js";
import type { QualitySessionDelta } from "../../tools/workspace/workspace-quality-god-file.js";
import type { ScanSession } from "../../tools/project-verify-baseline.js";
import { verifyBaselineRunner } from "../turn/run/done-check-baseline.js";
import { resolveEditRecoveryLimits } from "./edit-recovery-policy.js";

export interface CancelHost {
  readonly run: Pick<RunHandleState, "abortController">;
  readonly workspaceRoot: string;
  readonly submitCounters: Pick<SubmitCounterState, "noteCancelledShellTasks">;
}

/**
 * Abort in-flight provider streams and kill the foreground shell commands this
 * orchestrator's model and sub-agents are waiting on. Background handles
 * (dev servers, watchers) outlive the run, as they outlive a finished one.
 */
export function cancelOrchestratorRun(host: CancelHost): void {
  if (host.run.abortController) host.run.abortController.abort();
  host.submitCounters.noteCancelledShellTasks(
    killInFlightShellTasksOwnedBy(host.workspaceRoot, host)
  );
}

export function recordLiveTurnSurface(
  host: ToolSurfaceStateHost<"noteLiveTurnSurface"> & {
    history: { getHistory(): ProviderMessage[] };
  },
  surface: WarmTurnSurface
): void {
  host.toolSurface.noteLiveTurnSurface({
    ...surface,
    historyLength: host.history.getHistory().length
  });
}

/** Surface of the most recent live request, or undefined before the first turn. */
export function getWarmTurnSurface(
  host: ToolSurfaceStateHost<"lastLiveTurnSurface">
): WarmTurnSurface | undefined {
  return host.toolSurface.lastLiveTurnSurface;
}

/**
 * The live surface continued by what the model said after that request (its
 * final answer), for an idle side call that has to see the whole exchange. The
 * live request stays a byte prefix, so the call is still warm; the tail is
 * rendered as the next live request renders history. A history rewritten since
 * (compaction) cannot be continued, and the plain surface is returned.
 */
export function getForkSurface(
  host: ToolSurfaceStateHost<"lastLiveTurnSurface"> & { getHistory(): ProviderMessage[] }
): WarmTurnSurface | undefined {
  const surface = host.toolSurface.lastLiveTurnSurface;
  const history = host.getHistory();
  if (surface?.historyLength === undefined || history.length < surface.historyLength) {
    return surface;
  }
  const answer = history.slice(surface.historyLength).map((message) => ({ ...message }));
  if (answer.length === 0) return surface;
  return {
    ...surface,
    livePrefix: renderDerivedContextNotices([...surface.livePrefix, ...answer]),
    historyLength: history.length
  };
}

export function buildOrchestratorTodoTailReminder(
  getTodos:
    (() => Array<{ status: string; content: string; obligationEpochId?: string }>) | undefined,
  getActiveTodoObligationEpochId: (() => string | null) | undefined,
  registry: ToolRegistry,
  options: { suppress?: boolean } = {}
): string | undefined {
  return buildTodoTailReminder(getTodos, registry, {
    ...options,
    ...(getActiveTodoObligationEpochId ? { getActiveTodoObligationEpochId } : {})
  });
}

export function buildOrchestratorArtifactRecoveryOptions(
  getSkillWorkspacePolicy: AgentOrchestratorConfig["getSkillWorkspacePolicy"] | undefined
): { skillOwnsOutput?: true; workspaceRoot?: string } {
  const policy = getSkillWorkspacePolicy?.();
  if (policy?.suppressArtifactTools) {
    const recovery: { skillOwnsOutput: true; workspaceRoot?: string } = { skillOwnsOutput: true };
    if (policy.workspaceRoot) recovery.workspaceRoot = policy.workspaceRoot;
    return recovery;
  }
  return {};
}

export interface LoopAccessorHost {
  readonly run: { readonly activeLoopCtx: LoopTurnContext | undefined };
  readonly turnState: TurnStateMachine;
}

export function getQaGateState(
  host: LoopAccessorHost
): import("../qa-gate.js").QaGateState | undefined {
  return host.run.activeLoopCtx?.qaGateState;
}

export function getEvidenceLedger(
  host: LoopAccessorHost
): import("../evidence/evidence-ledger.js").EvidenceLedger | undefined {
  return host.run.activeLoopCtx?.evidenceLedger;
}

export function getSlicePlanActive(host: LoopAccessorHost): boolean {
  return (host.run.activeLoopCtx?.plan.slicePlanState?.slices.length ?? 0) > 0;
}

export function getFilesModifiedThisSession(host: LoopAccessorHost): string[] {
  return [...(host.run.activeLoopCtx?.files.filesModifiedThisSession.keys() ?? [])];
}

export function getQualitySessionDelta(host: LoopAccessorHost): QualitySessionDelta | undefined {
  return host.run.activeLoopCtx?.qualitySessionDelta();
}

export function noteSessionFileWriteBaseline(
  host: LoopAccessorHost,
  relPath: string,
  preWriteContent: string | null
): void {
  host.run.activeLoopCtx?.files.noteSessionFileWriteBaseline(relPath, preWriteContent);
}

/** What this run's scans are judged against: the files it created / grew and the tree before it. */
export function getScanSession(
  host: LoopAccessorHost & {
    readonly workspaceRoot: string;
    readonly preRunTree: AgentOrchestratorConfig["preRunTree"];
  }
): ScanSession {
  const sessionDelta = getQualitySessionDelta(host);
  const memo = host.run.activeLoopCtx?.baselineMemo;
  return {
    ...(sessionDelta ? { sessionDelta } : {}),
    ...(memo && host.preRunTree ? { verifyBaseline: verifyBaselineRunner(host, memo) } : {})
  };
}

/** Diagnostic-regression rollback arms per serving class (edit-recovery limits). */
export function isDiagnosticRollbackArmed(host: LoopAccessorHost): boolean {
  return resolveEditRecoveryLimits(host.run.activeLoopCtx?.taskHarness.servingClass)
    .rollbackOnDiagnosticRegression;
}

export function getTurnPhase(host: LoopAccessorHost): TurnPhase {
  return host.turnState.current;
}

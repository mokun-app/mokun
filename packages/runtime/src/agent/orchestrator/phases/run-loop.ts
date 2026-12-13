/**
 * The agent run loop spine.
 *
 * One submit's turn loop: bootstrap `LoopTurnContext`, create `TurnContext`,
 * dispatch assemble → stream → execute phases, then finalize run outcome.
 * Extracted from `AgentOrchestrator.runLoop`; the class keeps a one-line delegate.
 */

import { StreamHandler } from "../stream-handler.js";
import { LoopTurnContext } from "../loop-turn-context.js";
import { resolveLiveProviderContext } from "../../greenfield-task-detection.js";
import { recordHarnessTurn } from "../../intervention-telemetry.js";
import { recordTokenEstimateObservation } from "../../../models/token-calibration.js";
import { resolveEffectivePromptBudget } from "../provider-payload-policy.js";
import {
  resolveEffectiveReliabilityTier,
  resolveModelRuntimeProfile,
  type ModelRuntimeProfile
} from "../../../models/model-runtime-profile.js";
import type { ModelRole } from "../../../models/types.js";
import type { OrchestratorHost, StreamTelemetryCallbacks, TurnContext } from "./types.js";
import type { RunHandleHost } from "../host-run-state.js";
import { runAssembleRequestPhase } from "./assemble-request.js";
import { runStreamTurnPhase } from "./stream-turn.js";
import { runExecuteToolsPhase } from "./execute-tools.js";
import { applyTaskBudgetObservation } from "./task-budget-observe.js";
import { mergeProviderUsageReports } from "../usage-ledger.js";
import { HARNESS_STOP_MAX_TURNS } from "../../harness-stop.js";
import { completeTurn } from "./complete-turn.js";
import { resolvePostLoopTraceOutcome, shouldOverrideTraceWithCancel } from "./post-loop-outcome.js";
import { resolveExecuteReturnAnswer } from "../empty-turn-policy.js";
import { verificationOptOut } from "./completion-verification.js";
import { recoveryCount, type RecoveryFacadeHost } from "../recovery-facade.js";
import { FAILING_BATCHES_ABSOLUTE_KEY } from "../tool-call-post-effects-context.js";
import { aggregateSubmitTelemetry } from "../../../replay/submit-telemetry.js";
import { shouldInjectMemoryForQuery } from "../../turn-policy.js";
import { parseAttachmentEvidenceTargetsFromControls } from "../../attachment-evidence-policy.js";
import { ensureShellSettleNotices } from "../../../tools/definitions/handlers/shell/shell-task-settle-notify.js";
import {
  runWithShellTaskOwner,
  type ShellTaskOwner
} from "../../../tools/definitions/handlers/shell/shell-task-owner.js";
import { noteSuppressedError, toError } from "../../../utils/unknown-error.js";
import { noteSessionRunStarted } from "../../session-write-conflict.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

/** The history the submit spine drives beyond what its phases need. */
type RunLoopHistory = OrchestratorHost["history"] & {
  noteProviderPromptTokens(count: number, modelId?: string): void;
  hasPreparedMemorySubmit(): boolean;
  prepareMemorySubmit(
    input: import("../../../memory/memory-context-injector.js").MemorySubmitPrepareInput
  ): Promise<void>;
  commitMemoryInjectionForSubmit(promptBudgetTokens?: number): Promise<boolean>;
  addMessage(
    message: import("../../../provider/openai-compatible-gateway.js").ProviderMessage
  ): void;
};

type SubmitMemoryHost = { history: RunLoopHistory };

type BootstrapHost = SubmitMemoryHost &
  Pick<
    OrchestratorHost,
    | "activeRunControls"
    | "beginSpineSubmit"
    | "embedTexts"
    | "gateway"
    | "getLiveProviderContext"
    | "getMaxPromptTokens"
    | "getModelReliabilityTierOverride"
    | "getTodos"
    | "getWorkingFolder"
    | "modelForRole"
    | "modelProfileCache"
    | "onTaskHarnessContext"
    | "registry"
    | "responseMode"
    | "searchProjectKnowledge"
    | "sessionId"
    | "sessionSuccessfulToolchainInstall"
    | "thrashStrictnessAccumulator"
    | "traceRecorder"
    | "workspaceRoot"
  > &
  SubmitInputHost<
    "attachmentEvidenceTargets" | "designSelections" | "goalThisSubmit" | "traceSubmitId"
  > &
  RunHandleHost<"attachLoopCtx">;

type FailedRunHost = Pick<
  OrchestratorHost,
  "emitTurnEndedToClient" | "eventEmitter" | "id" | "setStatus" | "transitionTurn" | "turnState"
>;

type RunStateHost = Pick<OrchestratorHost, "activeRunControls"> &
  RunHandleHost<"clearControlCanary" | "detachLoopCtx" | "holdAbort" | "releaseAbort">;

type RunTraceHost = Pick<OrchestratorHost, "traceRecorder"> &
  SubmitInputHost<"traceSubmitId"> &
  RecoveryFacadeHost;

type TelemetryHost = SubmitMemoryHost & Pick<OrchestratorHost, "eventEmitter" | "id">;

type TurnsHost = Pick<OrchestratorHost, "maxTurns"> &
  Parameters<typeof runAssembleRequestPhase>[0] &
  Parameters<typeof runStreamTurnPhase>[0] &
  Parameters<typeof runExecuteToolsPhase>[0] &
  Parameters<typeof applyTaskBudgetObservation>[0];

type TurnLimitHost = SubmitMemoryHost &
  Pick<OrchestratorHost, "maxTurns"> &
  Parameters<typeof completeTurn>[0];

type RunOutcomeHost = Pick<OrchestratorHost, "transitionTurn" | "turnState">;

/** Everything one submit's spine and the phases it dispatches read or write on the host. */
export type RunLoopHost = BootstrapHost &
  FailedRunHost &
  RunStateHost &
  RunTraceHost &
  TelemetryHost &
  TurnsHost &
  TurnLimitHost &
  RunOutcomeHost &
  Pick<
    OrchestratorHost,
    | "acc"
    | "eventEmitter"
    | "id"
    | "responseMode"
    | "setStatus"
    | "subAgentHandler"
    | "workspaceRoot"
  >;

/**
 * One submit runs inside its own shell-task owner scope: every shell task the
 * model starts is stamped with this orchestrator + submit, so background-work
 * gates and settle notices never act on another submit's, chat's, sub-agent's
 * or the user's terminal tasks.
 */
export function runOrchestratorLoop(host: RunLoopHost, role: ModelRole): Promise<string> {
  const shellTaskOwner: ShellTaskOwner = {
    orchestrator: host,
    submit: {},
    ...(host.sessionId ? { sessionId: host.sessionId } : {})
  };
  return runWithShellTaskOwner(shellTaskOwner, () =>
    runOrchestratorLoopInScope(host, role, shellTaskOwner)
  );
}

/**
 * The live prompt budget this submit sizes its committed context blocks with
 * (project layer, memory). Resolved once at submit start and never per turn: the
 * blocks land in history append-only. Without a cached profile the configured
 * budget stands; unknown is the default window downstream.
 */
/**
 * The profile of the model serving this submit: its cached primed profile, else
 * the catalog / generic profile for its id. Another model's profile is never a
 * stand-in.
 */
export function submitModelProfile(
  cache: ReadonlyMap<string, ModelRuntimeProfile>,
  modelId: string
): ModelRuntimeProfile {
  return cache.get(modelId) ?? resolveModelRuntimeProfile(modelId);
}

function submitPromptBudget(
  host: Pick<OrchestratorHost, "getMaxPromptTokens">,
  profile: ModelRuntimeProfile | undefined,
  modelId: string
): number | undefined {
  const configured = host.getMaxPromptTokens?.();
  return profile ? resolveEffectivePromptBudget(profile, configured, modelId) : configured;
}

/** Prepare memory when the composer did not, then commit the submit's snapshot into history. */
async function commitSubmitMemory(
  host: SubmitMemoryHost,
  query: string,
  promptBudgetTokens: number | undefined
): Promise<void> {
  if (!host.history.hasPreparedMemorySubmit()) {
    await host.history.prepareMemorySubmit({
      query,
      gated: !shouldInjectMemoryForQuery(query)
    });
  }
  await host.history.commitMemoryInjectionForSubmit(promptBudgetTokens);
}

/**
 * Opens the submit and builds its `LoopTurnContext`, committing submit memory
 * into history. Runs before the loop's own try/finally, so the caller settles a
 * throw here through `settleFailedRun` + `releaseRunState`.
 */
async function bootstrapSubmitLoop(host: BootstrapHost, role: ModelRole): Promise<LoopTurnContext> {
  // One owner opens the submit and resets every submit-scoped budget, latch
  // and counter (reset-submit-scoped-state.ts `beginSubmit`). This
  // orchestrator is reused across turns in the same session.
  host.beginSpineSubmit();
  const roleSelection = await host.modelForRole(role);
  const cachedProfile = submitModelProfile(host.modelProfileCache, roleSelection.modelId);
  const tierOverride = host.getModelReliabilityTierOverride?.();
  const reliabilityTier = cachedProfile
    ? resolveEffectiveReliabilityTier(cachedProfile, tierOverride)
    : undefined;
  // GUI always supplies getLiveProviderContext (settings + live gateway).
  // Fallback is tests/eval: leftover settings URLs must not be the sole input —
  // hosted registry identity still wins inside resolveServingClass.
  const liveProvider =
    host.getLiveProviderContext?.() ??
    resolveLiveProviderContext({
      endpointUrl: host.gateway.getEndpointUrl?.(),
      gatewayIdentity: host.gateway.getProviderIdentity?.()
    });
  const attachmentEvidenceTargets =
    host.submitInput.attachmentEvidenceTargets.length > 0
      ? host.submitInput.attachmentEvidenceTargets.map((target) => ({ ...target }))
      : parseAttachmentEvidenceTargetsFromControls(host.activeRunControls.values());
  const promptBudgetTokens = submitPromptBudget(host, cachedProfile, roleSelection.modelId);
  const loopCtx = await LoopTurnContext.bootstrap({
    workspaceRoot: host.workspaceRoot,
    sessionId: host.sessionId,
    getHistory: () => host.history.getHistory(),
    ...(host.getTodos ? { getTodos: host.getTodos } : {}),
    addSystemMessage: (content) => {
      host.history.addSystemNoticeOnce(content);
    },
    responseMode: host.responseMode,
    attachmentEvidenceTargets,
    attachmentEvidenceEpoch: host.submitInput.traceSubmitId,
    designSelections: host.submitInput.designSelections,
    thrashStrictnessAccumulator: host.thrashStrictnessAccumulator,
    sessionSuccessfulToolchainInstall: host.sessionSuccessfulToolchainInstall,
    onScaffoldProgress: () => {
      host.sessionSuccessfulToolchainInstall = true;
      host.thrashStrictnessAccumulator.noteScaffoldProgress();
    },
    ...(host.searchProjectKnowledge ? { searchProjectKnowledge: host.searchProjectKnowledge } : {}),
    workingFolder: host.getWorkingFolder?.() ?? null,
    offeredToolNames: new Set(host.registry.all().map((tool) => tool.name)),
    ...(host.embedTexts ? { embedTexts: host.embedTexts } : {}),
    ...(host.submitInput.goalThisSubmit ? { goalRequested: true } : {}),
    ...(liveProvider.providerUrl ? { providerUrl: liveProvider.providerUrl } : {}),
    ...(liveProvider.provider ? { provider: liveProvider.provider } : {}),
    submitModelId: roleSelection.modelId,
    promptBudgetTokens,
    ...(reliabilityTier !== undefined ? { reliabilityTier } : {})
  });
  host.run.attachLoopCtx(loopCtx);
  noteSessionRunStarted(host.sessionId);
  host.onTaskHarnessContext?.(loopCtx.taskHarness);
  await commitSubmitMemory(host, loopCtx.userMessage, promptBudgetTokens);
  if (loopCtx.bootstrapRecord.bootstrapTiming && host.traceRecorder) {
    host.traceRecorder.record({
      type: "bootstrap_timing",
      submitId: host.submitInput.traceSubmitId,
      timing: loopCtx.bootstrapRecord.bootstrapTiming
    });
  }
  return loopCtx;
}

/** Terminal handling of a failed run: the client's turn closes and the status goes to `error`. */
function settleFailedRun(host: FailedRunHost, draft: string, error: unknown): void {
  host.emitTurnEndedToClient(draft, undefined, []);
  if (!host.turnState.isTerminal()) host.transitionTurn("failed", "exception");
  host.setStatus("error");
  host.eventEmitter.emit({
    type: "status",
    orchestratorId: host.id,
    status: "error",
    error: toError(error)
  });
}

/** Per-run host state that must not outlive the run (the next send is refused while it is set). */
function releaseRunState(host: RunStateHost): void {
  host.run.detachLoopCtx();
  host.activeRunControls.clear();
  host.run.clearControlCanary();
  host.run.releaseAbort();
}

/** Records the submit's telemetry summary and `run_finish`, then flushes the trace. */
async function closeRunTrace(
  host: RunTraceHost,
  outcome: TurnContext["traceOutcome"]
): Promise<void> {
  const recorder = host.traceRecorder;
  if (recorder && typeof recorder.getSubmitEvents === "function") {
    // `run_finish` is not recorded yet, so the aggregate takes the outcome directly.
    const failingBatches = recoveryCount(host, FAILING_BATCHES_ABSOLUTE_KEY, "submit");
    const summary = {
      ...aggregateSubmitTelemetry(recorder.getSubmitEvents(), outcome),
      ...(failingBatches > 0 ? { failingBatches } : {})
    };
    recorder.record({
      type: "submit_telemetry",
      submitId: host.submitInput.traceSubmitId,
      summary
    });
  }
  recorder?.record({ type: "run_finish", submitId: host.submitInput.traceSubmitId, outcome });
  await recorder?.flush();
}

/** The submit's `TurnContext`: per-turn fields start empty and are filled by `assemble-request`. */
function createTurnContext(
  host: TelemetryHost & Pick<OrchestratorHost, "acc">,
  role: ModelRole,
  abortSignal: AbortSignal,
  loopCtx: LoopTurnContext,
  shellTaskOwner: ShellTaskOwner
): TurnContext {
  const telemetryCallbacks = createStreamTelemetryCallbacks(host, () => tctx);
  const tctx: TurnContext = {
    role,
    abortSignal,
    loopCtx,
    shellTaskOwner,
    streamHandler: new StreamHandler(host.id, host.eventEmitter, host.acc, telemetryCallbacks),
    telemetryCallbacks,
    runBlocked: false,
    traceOutcome: "completed",
    cachedModelForRole: undefined,
    providerPayloadRejectionRetries: 0,
    runFrozenToolSpecs: undefined,
    runFrozenToolSpecsVersion: -1,
    runFrozenToolSchemaHash: undefined,
    calibrationModelId: "",
    calibrationEstimatedTokens: 0,
    calibrationPromptChars: 0,
    turnStart: 0,
    taskBudgetObservedThisTurn: false,
    lastProviderUsage: undefined,
    verifierSurfaceEnsured: false,
    toolSpecs: undefined,
    selectedModel: "",
    modelProfile: resolveModelRuntimeProfile(""),
    requestMessages: [],
    contextBudget: 0,
    completionMaxTokens: 0,
    effectiveThinking: false,
    sessionTemplateThinking: false,
    structuredToolModeThisTurn: false,
    inbandDialectThisTurn: undefined,
    forcedToolModeThisTurn: false,
    forceRequiredToolChoiceThisTurn: false,
    researchOnlyTurn: false,
    samplingParams: undefined,
    chatSeed: undefined,
    totalOutputBeforeTurn: "",
    lastSubstantialDeliverableBeforeTurn: ""
  };
  return tctx;
}

/** Stream telemetry: client rate/cache events, token calibration and the turn's provider usage. */
function createStreamTelemetryCallbacks(
  host: TelemetryHost,
  turn: () => TurnContext
): StreamTelemetryCallbacks {
  return {
    onPromptProgress: () => {},
    onPromptDone: () => {
      // Token rate tracking is handled by StreamHandler
    },
    onFirstToken: () => {
      // Notified by StreamHandler internally
    },
    onCompletionTokens: () => {
      // Notified by StreamHandler internally
    },
    onPromptTokens: (count: number) => {
      recordTokenEstimateObservation(
        turn().calibrationModelId,
        turn().calibrationEstimatedTokens,
        count,
        turn().calibrationPromptChars
      );
      host.history.noteProviderPromptTokens(count, turn().calibrationModelId);
    },
    onPromptCacheStats: (stats: { promptTokens: number; cachedTokens: number }) => {
      const total = stats.cachedTokens + stats.promptTokens;
      host.eventEmitter.emit({
        type: "stream_telemetry",
        orchestratorId: host.id,
        promptTokensProcessed: stats.promptTokens,
        promptTokensCached: stats.cachedTokens,
        ...(total > 0 ? { cacheHitRatio: stats.cachedTokens / total } : {})
      });
    },
    onProviderUsage: (usage) => {
      const current = turn();
      current.lastProviderUsage = mergeProviderUsageReports(current.lastProviderUsage, usage);
    }
  };
}

/** Assemble → stream → execute until a phase completes the turn, the cap is hit or the run aborts. */
async function runTurns(
  host: TurnsHost,
  tctx: TurnContext,
  loopCtx: LoopTurnContext,
  abortSignal: AbortSignal
): Promise<void> {
  while (loopCtx.output.turnCount < host.maxTurns && !abortSignal.aborted) {
    recordHarnessTurn();
    tctx.taskBudgetObservedThisTurn = false;
    tctx.lastProviderUsage = undefined;
    await runAssembleRequestPhase(host, tctx);
    const streamOutcome = await runStreamTurnPhase(host, tctx);
    if (streamOutcome.kind === "retry_turn") {
      // A rejected turn still cost a full prefill + generate — fold it into
      // the submit meter. Meter only; never completes the turn.
      applyTaskBudgetObservation(host, tctx);
      continue;
    }
    if (streamOutcome.kind === "complete") break;
    const turnOutcome = await runExecuteToolsPhase(
      host,
      tctx,
      streamOutcome.toolCalls,
      streamOutcome.content,
      streamOutcome.reasoningContent
    );
    if (turnOutcome.kind === "retry_turn") {
      applyTaskBudgetObservation(host, tctx);
      continue;
    }
    break;
  }
}

/** The turn cap reached without a completed turn: a soft-stop that invites the user to continue. */
function stopAtTurnLimit(
  host: TurnLimitHost,
  tctx: TurnContext,
  loopCtx: LoopTurnContext,
  abortSignal: AbortSignal
): void {
  if (
    loopCtx.output.turnCount >= host.maxTurns &&
    !abortSignal.aborted &&
    !loopCtx.output.completedNormally
  ) {
    const limitMsg = HARNESS_STOP_MAX_TURNS(host.maxTurns);
    host.history.addMessage({ role: "assistant", content: limitMsg });
    // Same funnel as every other soft-stop so completedNormally is set and a
    // second halt cannot stack.
    completeTurn(host, tctx, {
      outcome: "blocked",
      content: limitMsg,
      reason: "max_turns",
      verification: verificationOptOut("harness_stop")
    });
  }
}

/** Moves the turn state machine to the run's terminal phase and records the trace outcome. */
function settleRunOutcome(host: RunOutcomeHost, tctx: TurnContext, abortSignal: AbortSignal): void {
  if (host.turnState.current === "blocked") tctx.runBlocked = true;

  // A graceful soft-stop (runBlocked) wins over a late abort — the airlock
  // already emitted turn_ended and classified the run as blocked.
  const postLoopOutcome = resolvePostLoopTraceOutcome({
    runBlocked: tctx.runBlocked,
    aborted: abortSignal.aborted
  });
  if (postLoopOutcome === "blocked") {
    if (!host.turnState.isTerminal()) host.transitionTurn("blocked", "run_blocked");
    tctx.traceOutcome = "blocked";
  } else if (postLoopOutcome === "cancelled") {
    host.transitionTurn("cancelled", "abort_signal");
    tctx.traceOutcome = "cancelled";
  } else if (!host.turnState.isTerminal()) {
    host.transitionTurn("completing", "run_complete");
    host.transitionTurn("completed", "run_complete");
  }
}

async function runOrchestratorLoopInScope(
  host: RunLoopHost,
  role: ModelRole,
  shellTaskOwner: ShellTaskOwner
): Promise<string> {
  const ctx = host.run.holdAbort(new AbortController()).signal;
  let loopCtx: LoopTurnContext;
  try {
    loopCtx = await bootstrapSubmitLoop(host, role);
  } catch (error) {
    settleFailedRun(host, "", error);
    host.traceRecorder?.record({
      type: "run_finish",
      submitId: host.submitInput.traceSubmitId,
      outcome: "failed"
    });
    releaseRunState(host);
    throw error;
  }

  const tctx = createTurnContext(host, role, ctx, loopCtx, shellTaskOwner);
  const { streamHandler } = tctx;

  try {
    // Background-shell settle notices queue for this conversation and are
    // delivered at turn assembly — settles between submits ride along
    // (shell-task-settle-notify.ts).
    ensureShellSettleNotices(host.workspaceRoot);
    await runTurns(host, tctx, loopCtx, ctx);
    stopAtTurnLimit(host, tctx, loopCtx, ctx);
    settleRunOutcome(host, tctx, ctx);

    host.setStatus("closed");
    host.eventEmitter.emit({ type: "status", orchestratorId: host.id, status: "closed" });
    return resolveExecuteReturnAnswer({
      totalOutput: loopCtx.output.totalOutput,
      filesModifiedThisSession: loopCtx.filesModifiedThisSession.keys(),
      responseMode: host.responseMode
    });
  } catch (error) {
    tctx.traceOutcome = "failed";
    const draft = loopCtx.output.answerAwaitingClientCommit
      ? loopCtx.output.lastSubstantialDeliverable
      : "";
    settleFailedRun(host, draft, error);
    loopCtx.output.setAwaitingClientCommit(false);
    throw error;
  } finally {
    // A background sub-agent never outlives its submit: the final-turn gate
    // holds the answer for it, so one still running here means cancel or a
    // spent budget. Its interrupted report is delivered on the next submit.
    host.subAgentHandler.stopAll();
    if (shouldOverrideTraceWithCancel({ aborted: ctx.aborted, traceOutcome: tctx.traceOutcome })) {
      tctx.traceOutcome = "cancelled";
    }
    // Releasing run state must not depend on the trace flush: a rejecting
    // recorder would otherwise leave `abortController` set and refuse the next send.
    try {
      await closeRunTrace(host, tctx.traceOutcome);
    } catch (error) {
      noteSuppressedError("run-loop.closeRunTrace", error, "best-effort");
    }
    streamHandler.destroy();
    releaseRunState(host);
  }
}

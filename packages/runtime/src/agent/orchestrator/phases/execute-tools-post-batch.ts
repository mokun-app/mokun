/**
 * execute-tools sub-phase: everything that runs after a regular tool batch
 * has been executed and recorded — the
 * `applyRegularToolPostEffects` call (and its continue/break signal), and the
 * browser-QA observation loop check. See `runExecuteToolsPhase` for the
 * overall phase spine.
 */

import { applyRegularToolPostEffects } from "../tool-call-post-effects.js";
import {
  setStructuredRunControl,
  retireRecoveryRunControl,
  type RunControlHost
} from "../run-controls.js";
import { routeHarnessMessage } from "../harness-message-channel.js";
import {
  FAILING_BATCHES_TOTAL_KEY,
  type ApplyRegularToolPostEffectsOptions,
  type PostToolEffectsSink,
  type PostToolTurnAction
} from "../tool-call-post-effects-context.js";
import { batchClosesTurn, batchMadeWorkspaceProgress } from "../tool-progress-classes.js";
import {
  resolveModelRuntimeProfile,
  type ModelRuntimeProfile
} from "../../../models/model-runtime-profile.js";
import { resolveEditFormatForRole, runLoopRecovery } from "../loop-recovery.js";
import { recordUnrunCalls } from "./execute-tools-subagents.js";
import type { ModelRole } from "../../../models/types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { RecoveryEvent } from "../recovery-engine.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import {
  recordToolResults,
  type CompactedToolResultRow,
  type RecordToolResultsHost,
  type RawExecutedToolResultRow
} from "./execute-tools-record-results.js";
import { completeAbortedTurn } from "./abort-summary.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import type { ToolResultProvenance } from "../../provenance/types.js";
import {
  CODE_VERIFIER_REFRESH_REASON,
  codeVerifierRefreshQuery
} from "../../code-surface-policy.js";
import { WRITE_GATED_VERIFIER_WIRE_TOOLS } from "../../harness-check-plan.js";
import {
  completeTurn,
  continueAfterProgress,
  retryAfterRecovery,
  stopWithAnswer
} from "./complete-turn.js";
import { commitAnswerAndFinalize } from "./finalize-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

type ExecutedToolResultRow = {
  id: string;
  name: string;
  content: string;
  modelContent: string;
  provenance: ToolResultProvenance;
};

/**
 * Put a verifier on the wire the moment the run first writes.
 *
 * The code surface cold-pins the whole verify family; this refresh is the
 * invariant check for a surface that still lacks one (a pin keyed on writes is
 * computed before the first write, so it only takes effect on the *next*
 * submit), which would arm the done gates with no verifier on the wire.
 *
 * The first write is the event that arms `shouldEnforceFinalQaGate`, so it is
 * also the right moment to make the evidence obtainable. One refresh per submit,
 * on the same route `narrated_missing` uses — the re-prefill this costs is the
 * one AGENTS.md explicitly sanctions for a real capability gap.
 *
 * The probe asks about the model-facing FRONTDOOR that produces evidence for
 * every write-gated check (`WRITE_GATED_VERIFIER_WIRE_TOOLS`), never about the
 * internal auto-check ids (`WRITE_GATED_AUTO_CHECKS`). Those ids are legacy
 * frontdoors excluded from the code wire, so probing them made every writing
 * code submit spend a refresh slot and log a false `verifier_surface` warning.
 */
async function ensureVerifierReachableAfterFirstWrite(
  host: Pick<OrchestratorHost, "maybeRefreshToolsForContext" | "registry" | "traceRecorder"> &
    SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext
): Promise<void> {
  if (tctx.loopCtx.responseMode !== "code") return;
  if (tctx.verifierSurfaceEnsured) return;
  if (tctx.loopCtx.filesModifiedThisSession.size === 0) return;
  tctx.verifierSurfaceEnsured = true;
  const missing = WRITE_GATED_VERIFIER_WIRE_TOOLS.filter((name) => !host.registry.has(name));
  if (missing.length === 0) return;
  const refreshed = await host.maybeRefreshToolsForContext(
    CODE_VERIFIER_REFRESH_REASON,
    codeVerifierRefreshQuery(
      `files were written; the done gates will require evidence from ${missing.join(", ")}`
    )
  );
  // The refresh can be refused (rerank budget spent, no refresh host), and the
  // run then reaches the final milestone with the verifiers still absent. The
  // gates stay silent, so leave an explanation in the trace.
  if (!refreshed) {
    // This is an internal capability assertion/telemetry event. Missing
    // verifiers after a refused refresh is not a model-facing guard: the
    // final QA owner decides whether completion can proceed.
    host.traceRecorder?.record({
      type: "policy_decision",
      submitId: host.submitInput.traceSubmitId,
      callId: "verifier-surface",
      toolName: missing[0] ?? "workspace_verify_project",
      layer: "snapshot",
      decision: "warn",
      artifactId: "verifier_surface",
      subject: missing.join(", "),
      reason: "write-gated verifiers are missing and the surface refresh was refused"
    });
  }
}

type RefundFailingBatchesHost = Pick<OrchestratorHost, "resetSubmitRecoveryBudget">;

/** A batch that changed the workspace refunds the submit-wide failing-batch ceiling. */
function refundFailingBatchesOnProgress(
  host: RefundFailingBatchesHost,
  regularCalls: readonly ProviderToolCall[],
  results: readonly ExecutedToolResultRow[]
): void {
  if (batchMadeWorkspaceProgress(regularCalls, results)) {
    host.resetSubmitRecoveryBudget(FAILING_BATCHES_TOTAL_KEY);
  }
}

type PostToolStop = Extract<PostToolTurnAction, { kind: "stop" }>;

type StopRunAfterPostEffectsHost = Parameters<typeof stopWithAnswer>[0] &
  Parameters<typeof recordUnrunCalls>[0];

/** The run stops here: a hook stop keeps the answer beside it, budget exhaustion a blocked soft-stop. */
function stopRunAfterPostEffects(
  host: StopRunAfterPostEffectsHost,
  tctx: TurnContext,
  spawnCalls: readonly ProviderToolCall[],
  stop: PostToolStop,
  content: string
): TurnOutcome {
  // Same-batch spawns get explicit results first, so no spawn_subagent call is
  // left unpaired ahead of the stop text.
  recordUnrunCalls(host, spawnCalls, "the run stopped before sub-agents were started");
  if (stop.reason === "post_tool_hook") {
    // A hook stop keeps whatever the model already produced beside the stop:
    // turn_ended shows answer+stop, totalOutput only
    // gains the stop (the answer was already counted in stream-turn).
    const answer = content.trim();
    host.history.addMessage({ role: "assistant", content: stop.stopText });
    tctx.loopCtx.output.append(`${stop.stopText}\n`);
    return completeTurn(host, tctx, {
      outcome: "blocked",
      content: answer ? `${answer}\n\n---\n\n${stop.stopText}` : stop.stopText,
      appendToOutput: false,
      reason: stop.reason,
      verification: verificationOptOut("harness_stop")
    });
  }
  // Budget exhaustion is a blocked soft-stop that keeps the model's latest
  // substantial answer visible under an unverified label — never a throw.
  return stopWithAnswer(host, tctx, stop.stopText, stop.reason, verificationOptOut("harness_stop"));
}

export interface PostToolBatchOutcome {
  /** Terminal TurnOutcome for the caller to return immediately, if any. */
  outcome: TurnOutcome | null;
  /**
   * A charged retry held back until same-batch spawns have run: their
   * results must land (tool pairing) before the retry re-queues the
   * request, and the event must not vanish silently when they are pending.
   */
  deferredRetry?: RecoveryEvent;
}

type PostEffectsOptions = ApplyRegularToolPostEffectsOptions;

type PostEffectsRecoveryHost = Pick<OrchestratorHost, "maxLoopRecoveries" | "recordRecovery"> &
  SubmitCountersHost<"noteLoopRecovery">;

/** Spends a submit recovery budget for the post-effects; the default `loop_global` charge counts as a loop recovery. */
function chargePostEffectsRecovery(
  host: PostEffectsRecoveryHost,
  {
    subject,
    cause,
    remedy,
    budgetKey,
    causeCode,
    limit,
    ceiling,
    countOnly
  }: Parameters<PostEffectsOptions["requestLoopRecovery"]>[0]
): RecoveryEvent {
  const event = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject,
      causeCode: causeCode ?? "consecutive_tool_failures",
      budgetKey: budgetKey ?? "loop_global",
      cause,
      remedy,
      scope: "submit",
      ...(countOnly ? { countOnly } : {})
    },
    limit ?? host.maxLoopRecoveries,
    ceiling
  );
  if (!budgetKey) host.submitCounters.noteLoopRecovery(event.attempt);
  return event;
}

/** The runtime profile of the model serving a role, cached per model id. */
async function resolveProfileForRole(
  host: Pick<OrchestratorHost, "modelForRole" | "modelProfileCache">,
  activeRole: ModelRole
): Promise<ModelRuntimeProfile> {
  const modelId = (await host.modelForRole(activeRole)).modelId;
  let profile = host.modelProfileCache.get(modelId);
  if (!profile) {
    profile = resolveModelRuntimeProfile(modelId);
    host.modelProfileCache.set(modelId, profile);
  }
  return profile;
}

/** The recovery router's diagnosis, run as an append-turn on the live prefix. */
async function diagnoseStuckLoop(
  host: Pick<
    OrchestratorHost,
    "gateway" | "getWarmTurnSurface" | "history" | "modelForRole" | "modelProfileCache"
  >,
  abortSignal: AbortSignal | undefined,
  stuckOn: string,
  loopDescription: string | undefined,
  activeRole: ModelRole
): Promise<string> {
  return runLoopRecovery({
    stuckOn,
    ...(loopDescription ? { loopDescription } : {}),
    activeRole,
    recentHistory: host.history.getHistory().slice(-12),
    // Append-turn instead of a side request — see `RunLoopRecoveryOptions.warmSurface`.
    ...(host.getWarmTurnSurface() ? { warmSurface: host.getWarmTurnSurface() } : {}),
    modelForRole: (r) => host.modelForRole(r),
    resolveEditFormat: (r) =>
      resolveEditFormatForRole(r, (mr) => host.modelForRole(mr), host.modelProfileCache),
    gateway: host.gateway,
    abortSignal
  });
}

type PostEffectsSinkHost = RunControlHost & Pick<OrchestratorHost, "history" | "setRunControl">;

/** Where the post-effects write: history notices, run controls. */
function buildPostEffectsSink(host: PostEffectsSinkHost): PostToolEffectsSink {
  return {
    addSystemMessage: (msgContent, channel) =>
      routeHarnessMessage(
        {
          onHistory: (content) => {
            host.history.addSystemNoticeOnce(content);
          },
          onSteering: (controlKey, content) => host.setRunControl(controlKey, content)
        },
        msgContent,
        channel
      ),
    addStructuredControl: (key, state, options) =>
      setStructuredRunControl(host, key, state, options),
    retireRunControl: (key) => retireRecoveryRunControl(host, key)
  };
}

type ApplyPostEffectsHost = PostEffectsRecoveryHost &
  PostEffectsSinkHost &
  Parameters<typeof diagnoseStuckLoop>[0] &
  Parameters<typeof resolveProfileForRole>[0] &
  Pick<
    OrchestratorHost,
    | "hookRunner"
    | "id"
    | "loopGuard"
    | "preRunTree"
    | "registry"
    | "traceRecorder"
    | "workspaceRoot"
  > &
  SubmitInputHost<"traceSubmitId">;

/** The tool-call post-effects (write ledger, QA evidence, edit recovery, failure clusters) for one batch. */
function applyPostEffects(
  host: ApplyPostEffectsHost,
  tctx: TurnContext,
  regularCalls: ProviderToolCall[],
  results: ExecutedToolResultRow[],
  compactedResults: CompactedToolResultRow[]
): Promise<PostToolTurnAction> {
  const { role, loopCtx, modelProfile } = tctx;
  return applyRegularToolPostEffects({
    regularCalls,
    results,
    compactedResults,
    role,
    loopCtx,
    preferredEditFormat: modelProfile.preferredEditFormat,
    workspaceRoot: host.workspaceRoot,
    history: host.history,
    loopGuard: host.loopGuard,
    requestLoopRecovery: (input) => chargePostEffectsRecovery(host, input),
    traceSubmitId: host.submitInput.traceSubmitId,
    ...(host.traceRecorder ? { traceRecorder: host.traceRecorder } : {}),
    abortSignal: tctx.abortSignal,
    ...(host.id ? { agentId: host.id } : {}),
    ...(host.hookRunner ? { hookRunner: host.hookRunner } : {}),
    ...(host.preRunTree ? { preRunTree: host.preRunTree } : {}),
    registryToolNames: host.registry.all().map((tool) => tool.name),
    resolveModelProfile: (activeRole) => resolveProfileForRole(host, activeRole),
    runLoopRecovery: (stuckOn, loopDescription, activeRole) =>
      diagnoseStuckLoop(host, tctx.abortSignal, stuckOn, loopDescription, activeRole),
    sink: buildPostEffectsSink(host)
  });
}

type ResolvePostActionHost = StopRunAfterPostEffectsHost &
  Parameters<typeof commitAnswerAndFinalize>[0];

/** Turns the post-effects verdict into the batch outcome: close the turn on the answer, continue, retry, or stop. */
async function resolvePostBatchAction(
  host: ResolvePostActionHost,
  tctx: TurnContext,
  regularCalls: readonly ProviderToolCall[],
  spawnCalls: readonly ProviderToolCall[],
  results: readonly ExecutedToolResultRow[],
  content: string,
  postAction: PostToolTurnAction
): Promise<PostToolBatchOutcome> {
  // spawn_subagent calls in the same batch still need their results (tool
  // pairing) and are progress — let the phase spawn them instead of retrying.
  const spawnPending = spawnCalls.length > 0;
  // A batch of nothing but presentation-only calls (suggest_followups) beside
  // answer text needs no model continuation: the text is the answer, and it
  // passes the same final-turn gates a text-only turn does.
  const proceeds = postAction === "none" || postAction === "continue_loop";
  if (
    proceeds &&
    !spawnPending &&
    content.trim() !== "" &&
    batchClosesTurn(regularCalls, results)
  ) {
    return { outcome: await commitAnswerAndFinalize(host, tctx, content, undefined, true) };
  }
  if (postAction === "continue_loop") {
    if (!spawnPending) return { outcome: continueAfterProgress("tool_batch_executed") };
  } else if (postAction !== "none" && postAction.kind === "retry") {
    if (spawnPending) {
      // Spawns run first (tool pairing); the already-charged event defers to
      // the caller instead of falling through to plain null, where it would
      // be spent with no outcome, no steer and no telemetry.
      return { outcome: null, deferredRetry: postAction.event };
    }
    return { outcome: retryAfterRecovery(postAction.event) };
  } else if (postAction !== "none") {
    return { outcome: stopRunAfterPostEffects(host, tctx, spawnCalls, postAction, content) };
  }

  return { outcome: null };
}

export type PostToolBatchHost = ApplyPostEffectsHost &
  ResolvePostActionHost &
  RefundFailingBatchesHost &
  Parameters<typeof ensureVerifierReachableAfterFirstWrite>[0];

/**
 * Runs `applyRegularToolPostEffects`, and then — only when nothing above asked to
 * stop — checks the final-answer side-effect-tool shortcut and the browser
 * QA observation loop. Returns a `TurnOutcome` when the caller must return
 * immediately, or `null` to fall through to sub-agent spawning.
 */
export async function runPostToolBatchEffects(
  host: PostToolBatchHost,
  tctx: TurnContext,
  regularCalls: ProviderToolCall[],
  spawnCalls: readonly ProviderToolCall[],
  results: ExecutedToolResultRow[],
  compactedResults: CompactedToolResultRow[],
  content: string
): Promise<PostToolBatchOutcome> {
  await ensureVerifierReachableAfterFirstWrite(host, tctx);

  refundFailingBatchesOnProgress(host, regularCalls, results);
  const postAction = await applyPostEffects(host, tctx, regularCalls, results, compactedResults);
  return resolvePostBatchAction(host, tctx, regularCalls, spawnCalls, results, content, postAction);
}

export type SettleAbortedBatchHost = PostToolBatchHost &
  RecordToolResultsHost &
  Parameters<typeof recordUnrunCalls>[0] &
  Parameters<typeof completeAbortedTurn>[0];

/**
 * A cancel that lands after streaming or in the middle of a batch. Calls that
 * already ran have changed the workspace, so their rows are recorded and run
 * through the post-effects (write ledger, QA evidence), except those the cancel
 * itself interrupted; every other call is answered as not run, which keeps the assistant message paired. The cancel
 * has already decided the outcome — a failing post-effect never replaces it.
 */
export async function settleAbortedBatch(
  host: SettleAbortedBatchHost,
  tctx: TurnContext,
  batch: {
    regularCalls: readonly ProviderToolCall[];
    /** Index-aligned with `regularCalls`; holes for calls that never ran. */
    results?: readonly (RawExecutedToolResultRow | undefined)[];
    guardSteerNotes?: Map<string, string[]>;
  },
  spawnCalls: readonly ProviderToolCall[],
  content: string
): Promise<TurnOutcome> {
  const {
    regularCalls: calls,
    results: executed = [],
    guardSteerNotes = new Map<string, string[]>()
  } = batch;
  const ranIndexes = calls.flatMap((_, index) => (executed[index] ? [index] : []));
  const ranCalls = ranIndexes.map((index) => calls[index]!);
  const ranRows = ranIndexes.map((index) => executed[index]!);
  const unrunCalls = [...calls.filter((_, index) => !executed[index]), ...spawnCalls];
  let recorded: Awaited<ReturnType<typeof recordToolResults>> | null = null;
  try {
    if (ranRows.length > 0) {
      recorded = await recordToolResults(host, tctx, ranCalls, ranRows, guardSteerNotes);
    }
  } catch (error) {
    noteSuppressedError("execute-tools.settleAbortedBatch.record", error, "best-effort");
  }
  // Answering the unrun calls keeps the assistant message paired; it never
  // depends on the ran rows having been recorded.
  try {
    recordUnrunCalls(host, unrunCalls, "the run was cancelled");
  } catch (error) {
    noteSuppressedError("execute-tools.settleAbortedBatch.unrun", error, "best-effort");
  }
  try {
    if (recorded) {
      // A call cancelled mid-handler has no outcome to book: its row is in
      // history, but it feeds no ledger, evidence or budget.
      const settled = ranCalls.flatMap((_, index) =>
        recorded!.results[index]?.unrun === "cancelled" ? [] : [index]
      );
      if (settled.length > 0) {
        await runPostToolBatchEffects(
          host,
          tctx,
          settled.map((index) => ranCalls[index]!),
          [],
          settled.map((index) => recorded!.results[index]!),
          settled.map((index) => recorded!.compactedResults[index]!),
          content
        );
      }
    }
  } catch (error) {
    noteSuppressedError("execute-tools.settleAbortedBatch", error, "best-effort");
  }
  return completeAbortedTurn(host, tctx);
}

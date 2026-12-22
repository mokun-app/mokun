/**
 * The `policy` + `executing` + `recording` phases.
 *
 * Entry point for everything after `stream-turn.ts` resolves tool calls:
 * loop-cycle policy checks (only relevant when the turn requested tools),
 * then either:
 *   - text-only: history commit + deferred client `turn_ended` until
 *     `finalize-turn.ts` gates deliver (answer-commit plane), or
 *   - with tools: emit `turn_ended` + run the guard/airlock/execute/record
 *     pipeline plus sub-agent spawning.
 *
 * The pipeline itself is split by sub-phase into sibling
 * `execute-tools-*.ts` modules (loop-cycle guard, repetition
 * guard, guard+execute, result recording, post-batch effects, sub-agent
 * spawning); this file is the thin spine that calls each in the original
 * order. `guardSteerNotes` / `airlockOutcomes` / `airlockInputs` stay local
 * to `execute-tools-guard-and-run.ts`, never on `TurnContext`.
 */

import type { RunHandleHost } from "../host-run-state.js";
import type { ToolSurfaceStateHost } from "../host-tool-surface-state.js";
import { commitAnswerAndFinalize } from "./finalize-turn.js";
import {
  checkToolCallLoopCycle,
  type ToolCallLoopCycleHost
} from "./execute-tools-loop-cycle-guard.js";
import {
  applyPostToolCallBookkeeping,
  checkToolCallRepetitionGuard,
  judgeObservationBatch,
  type RepetitionGuardHost
} from "./execute-tools-repetition-guard.js";
import {
  runToolGuardAndExecute,
  type ToolGuardAndExecuteHost,
  type ToolGuardAndExecuteResult
} from "./execute-tools-guard-and-run.js";
import { admitCapabilityCalls, type AdmittedTool } from "../capability-call-admission.js";
import { isToolInSnapshot } from "../tool-snapshot.js";
import { recordToolResults, type RecordToolResultsHost } from "./execute-tools-record-results.js";
import {
  runPostToolBatchEffects,
  settleAbortedBatch,
  type PostToolBatchHost,
  type PostToolBatchOutcome,
  type SettleAbortedBatchHost
} from "./execute-tools-post-batch.js";
import { recordUnrunCalls, runSpawnSubAgentsPhase } from "./execute-tools-subagents.js";
import { continueAfterProgress, retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import { HARNESS_STOP_GUARD_REJECTIONS } from "../../harness-stop.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  observeTurnEfficiency,
  extractReadSubjectsFromToolCalls
} from "../turn-efficiency-advisor.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { applyTaskBudgetObservation } from "./task-budget-observe.js";
import { verificationOptOut } from "./completion-verification.js";
import { batchCountsAsMomentum } from "../tool-progress-classes.js";
import {
  REFUSED_BATCH_BUDGET_KEY,
  REFUSED_BATCH_LIMIT
} from "../tool-call-post-effects-context.js";
import { SUB_AGENT_TOOL_NAMES } from "../sub-agent-spawn-turn.js";
import { persistedTextReusesUntrusted } from "../../provenance/high-risk-action-guard.js";
import {
  observedToolResultsFrom,
  runWithObservedToolResults,
  runWithOutsideContentCheck,
  runWithToolContextBudget
} from "../../../tools/tool-call-context.js";

/** Drops the streamed assistant turn from the client view and rewinds the output counters it added. */
function discardAssistantTurn(
  host: Pick<OrchestratorHost, "discardVisibleAssistantTurn">,
  tctx: TurnContext,
  code = "tool_loop_cycle"
): void {
  host.discardVisibleAssistantTurn(undefined, { code });
  tctx.loopCtx.output.restore({
    totalOutput: tctx.totalOutputBeforeTurn,
    lastSubstantialDeliverable: tctx.lastSubstantialDeliverableBeforeTurn
  });
}

/** Tool turns: commit narration immediately (Cursor-style rail), then record the calls. */
function commitToolTurn(
  host: Pick<OrchestratorHost, "emitTurnEndedToClient" | "history">,
  loopCtx: TurnContext["loopCtx"],
  toolCalls: ProviderToolCall[],
  content: string,
  reasoningContent: string | undefined
): void {
  loopCtx.output.setAwaitingClientCommit(false);
  host.emitTurnEndedToClient(content, reasoningContent, toolCalls);
  host.history.dropTrailingNoThinkAnchor();
  host.history.addMessage({
    role: "assistant",
    // Keep pre-tool prose visible in the UI via turn_ended, but do not
    // feed it back into the continuation turn. Local models sometimes
    // misread their own filler ("I'll check...") as fresh user context.
    tool_calls: toolCalls,
    ...(reasoningContent ? { reasoning_content: reasoningContent } : {})
  });
}

interface SplitBatch {
  spawnCalls: ProviderToolCall[];
  regularCalls: ProviderToolCall[];
  admitted: ReadonlyMap<string, AdmittedTool>;
}

/** Resolves fork-skill and capability calls to what really runs, then splits off the sub-agent calls. */
function splitToolBatch(
  host: Pick<OrchestratorHost, "forkSkillCall" | "registry" | "resolveCapabilityCall"> &
    ToolSurfaceStateHost<"activeToolSnapshot">,
  loopCtx: TurnContext["loopCtx"],
  toolCalls: ProviderToolCall[]
): SplitBatch {
  // A `context: fork` skill runs as a sub-agent.
  const forked = host.forkSkillCall
    ? toolCalls.map((tc) => host.forkSkillCall!(tc, loopCtx.userMessage) ?? tc)
    : toolCalls;
  // `call_mcp_tool` runs as its inner `mcp_*` tool from here on (same call id),
  // so every guard / permission / budget plane sees the real tool.
  const { calls: batch, admitted } = admitCapabilityCalls(
    forked,
    host.resolveCapabilityCall,
    (name) => isToolInSnapshot(host.toolSurface.activeToolSnapshot, name) && host.registry.has(name)
  );
  const spawnCalls = batch.filter((tc) => SUB_AGENT_TOOL_NAMES.has(tc.function.name));
  const regularCalls = batch.filter((tc) => !SUB_AGENT_TOOL_NAMES.has(tc.function.name));
  return { spawnCalls, regularCalls, admitted };
}

type RejectedBatchHost = Parameters<typeof stopWithAnswer>[0] &
  Parameters<typeof recordUnrunCalls>[0] &
  Pick<OrchestratorHost, "recordRecovery">;

/** Every call was refused by the pre-guards: retry under a finite budget, or stop when it is spent. */
function settleRejectedBatch(
  host: RejectedBatchHost,
  tctx: TurnContext,
  regularCalls: readonly ProviderToolCall[],
  spawnCalls: readonly ProviderToolCall[]
): TurnOutcome {
  const rejectedRecovery = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: regularCalls.map((tc) => tc.function.name).join(", "),
      causeCode: "pre_guard_rejected_batch",
      // One budget for every wholesale-refused batch — pre-guard here,
      // execution-time refusals in the post-effect failure cluster.
      budgetKey: REFUSED_BATCH_BUDGET_KEY,
      cause: "every tool call in the batch was rejected by the pre-guards",
      remedy: "follow the guard results and choose an allowed call",
      scope: "submit"
    },
    REFUSED_BATCH_LIMIT
  );
  if (!rejectedRecovery.allowed) {
    recordUnrunCalls(host, spawnCalls, "the run stopped before sub-agents were started");
    return stopWithAnswer(
      host,
      tctx,
      HARNESS_STOP_GUARD_REJECTIONS(rejectedRecovery.limit),
      "pre_guard_rejections_exhausted",
      verificationOptOut("harness_stop")
    );
  }
  // Every call of the assistant turn needs a result before the retry —
  // the sub-agent calls of this batch did not run either.
  recordUnrunCalls(
    host,
    spawnCalls,
    "the rest of this batch was refused; call it again if it is still needed"
  );
  return retryAfterRecovery(rejectedRecovery);
}

type GuardedBatch =
  { outcome: TurnOutcome } | { outcome: null; guardAndRun: ToolGuardAndExecuteResult };

type GuardAndExecuteStepHost = ToolGuardAndExecuteHost &
  RejectedBatchHost &
  SettleAbortedBatchHost &
  Pick<OrchestratorHost, "history"> &
  RunHandleHost<"abortController">;

/** Guards and executes the regular calls; stops early on a rejected batch or a cancel. */
async function guardAndExecuteBatch(
  host: GuardAndExecuteStepHost,
  tctx: TurnContext,
  split: SplitBatch,
  content: string
): Promise<GuardedBatch> {
  const { role, loopCtx, modelProfile } = tctx;
  const { regularCalls, spawnCalls, admitted } = split;
  // H2: abort after stream / before execute — do not run the mutating batch.
  if (host.run.abortController?.signal.aborted) {
    return { outcome: await settleAbortedBatch(host, tctx, { regularCalls }, spawnCalls, content) };
  }
  // Handlers that build large results size them from the same live budget
  // the history plane will compact them against (`tool-call-context.ts`).
  // Data checks resolve a URL / connector id source to what this conversation's
  // tools returned for it (read lazily, only when a handler asks).
  const guardAndRun = await runWithToolContextBudget(tctx.contextBudget, () =>
    runWithObservedToolResults(
      () => observedToolResultsFrom(host.history.getHistory()),
      () =>
        runWithOutsideContentCheck(
          (text) =>
            persistedTextReusesUntrusted({
              text,
              trustedMessages: host.history.getHistory(),
              ledger: host.untrustedContentLedger
            }),
          () =>
            runToolGuardAndExecute(
              host,
              regularCalls,
              spawnCalls.length,
              role,
              loopCtx,
              modelProfile,
              admitted
            )
        )
    )
  );
  if (guardAndRun.outcome) return { outcome: guardAndRun.outcome };
  if (guardAndRun.batchRejected) {
    return { outcome: settleRejectedBatch(host, tctx, regularCalls, spawnCalls) };
  }
  if (host.run.abortController?.signal.aborted) {
    return { outcome: await settleAbortedBatch(host, tctx, guardAndRun, spawnCalls, content) };
  }
  return { outcome: null, guardAndRun };
}

/** Counts the batch toward the productive-turn streak and the active recovery's progress. */
function trackBatchMomentum(
  loopCtx: TurnContext["loopCtx"],
  regularCalls: readonly ProviderToolCall[],
  results: ToolGuardAndExecuteResult["results"]
): void {
  const productiveTurn = batchCountsAsMomentum(regularCalls, results);
  if (productiveTurn) {
    loopCtx.steering.noteProductiveTurn(Boolean(loopCtx.activeRecoveryMode));
  } else {
    loopCtx.steering.noteUnproductiveTurn();
  }
}

/**
 * Cross-turn efficiency: never batching, or researching without producing.
 * Structured advisory — both patterns are legal, just expensive.
 * Pass read subjects so expanding coverage is quieter than
 * stagnant re-reads of the same path.
 */
function adviseTurnEfficiency(
  host: RunControlHost,
  loopCtx: TurnContext["loopCtx"],
  regularCalls: readonly ProviderToolCall[]
): void {
  const efficiencyAdvice = observeTurnEfficiency(
    loopCtx.turnEfficiency,
    regularCalls.map((call) => ({
      name: call.function.name,
      arguments: call.function.arguments
    })),
    {
      loopCtx,
      readSubjects: extractReadSubjectsFromToolCalls(
        regularCalls.map((call) => ({
          name: call.function.name,
          arguments: call.function.arguments
        }))
      )
    }
  );
  if (efficiencyAdvice) {
    setStructuredRunControl(host, "turn-efficiency", efficiencyAdvice, {
      oneShot: true,
      family: "optimization_nudge"
    });
  }
}

type RecordedBatch = { outcome: TurnOutcome } | { outcome: null; postBatch: PostToolBatchOutcome };

type RecordAndEffectsHost = RecordToolResultsHost &
  PostToolBatchHost &
  Parameters<typeof applyTaskBudgetObservation>[0] &
  Parameters<typeof recordUnrunCalls>[0] &
  Pick<OrchestratorHost, "loopGuard" | "sessionShellGrants">;

/** Records the batch's results, tracks its progress, then runs the post-effects. */
async function recordBatchAndRunEffects(
  host: RecordAndEffectsHost,
  tctx: TurnContext,
  guardAndRun: ToolGuardAndExecuteResult,
  spawnCalls: readonly ProviderToolCall[],
  content: string
): Promise<RecordedBatch> {
  const { loopCtx } = tctx;
  const { regularCalls } = guardAndRun;
  const recorded = await recordToolResults(
    host,
    tctx,
    regularCalls,
    guardAndRun.results,
    guardAndRun.guardSteerNotes
  );
  if (recorded.outcome) return { outcome: recorded.outcome };

  trackBatchMomentum(loopCtx, regularCalls, guardAndRun.results);
  adviseTurnEfficiency(host, loopCtx, regularCalls);

  // Meter only — never returns a halt outcome.
  applyTaskBudgetObservation(host, tctx);

  // Feed the batch's outcome back to the loop guard so a later repeat of the
  // same call can be answered with what it returned instead of a bare "stop".
  host.loopGuard.rememberToolResults(
    regularCalls,
    recorded.results.map((row) => `${row.name}: ${row.modelContent}`).join(" | ")
  );
  // Every flag is read, so none is left for a later batch that reuses a call id.
  const ranInSandbox = regularCalls.filter((tc) => host.sessionShellGrants?.takeSandboxRun(tc.id));
  if (ranInSandbox.length > 0) host.loopGuard.forgetRepeat(regularCalls);
  if (spawnCalls.length === 0) {
    judgeObservationBatch(host, tctx.loopCtx, regularCalls, recorded.results);
  }

  const postBatch = await runPostToolBatchEffects(
    host,
    tctx,
    regularCalls,
    spawnCalls,
    recorded.results,
    recorded.compactedResults,
    content
  );
  if (postBatch.outcome) return { outcome: postBatch.outcome };

  // A missing tool forced a surface refresh. Retry now that everything the
  // batch actually did has been recorded in history and in the post-effects
  // ledgers — the retry must not cost the work that already landed.
  if (recorded.retryAfterEffects) {
    recordUnrunCalls(
      host,
      spawnCalls,
      "the tool surface was refreshed first; call it again if it is still needed"
    );
    return { outcome: recorded.retryAfterEffects };
  }
  return { outcome: null, postBatch };
}

/** The turn's calls are recorded: advance the turn state, signal idle. */
function finishToolTurn(
  host: Pick<OrchestratorHost, "eventEmitter" | "id" | "transitionTurn" | "turnState">
): void {
  if (host.turnState.current === "recording" || host.turnState.current === "policy") {
    host.transitionTurn("verifying", "turn_recorded");
  }

  // Context compaction is intentionally performed synchronously at the
  // start of each request. Running it in the background here can race
  // with the next turn and overwrite freshly appended messages.

  host.eventEmitter.emit({ type: "status", orchestratorId: host.id, status: "idle" });
}

export type ExecuteToolsHost = GuardAndExecuteStepHost &
  RecordAndEffectsHost &
  ToolCallLoopCycleHost &
  RepetitionGuardHost &
  Parameters<typeof applyPostToolCallBookkeeping>[0] &
  Parameters<typeof runSpawnSubAgentsPhase>[0] &
  Parameters<typeof commitAnswerAndFinalize>[0] &
  Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "emitTurnEndedToClient"
    | "forkSkillCall"
    | "resolveCapabilityCall"
  >;

/** Runs policy + executing + recording for one turn's resolved tool calls (possibly empty). */
export async function runExecuteToolsPhase(
  host: ExecuteToolsHost,
  tctx: TurnContext,
  toolCalls: ProviderToolCall[],
  content: string,
  reasoningContent: string | undefined
): Promise<TurnOutcome> {
  const { loopCtx } = tctx;

  if (toolCalls.length > 0) {
    const cycleOutcome = await checkToolCallLoopCycle(
      host,
      tctx,
      content,
      reasoningContent,
      toolCalls,
      (code) => discardAssistantTurn(host, tctx, code)
    );
    if (cycleOutcome) return cycleOutcome;
  }

  if (toolCalls.length > 0) {
    commitToolTurn(host, loopCtx, toolCalls, content, reasoningContent);
  } else {
    // Text-only: defer client commit until final-turn gates deliver
    // (answer-commit plane). Streaming text stays visible as a draft.
    return commitAnswerAndFinalize(host, tctx, content, reasoningContent, false);
  }

  applyPostToolCallBookkeeping(host);
  const repetitionOutcome = await checkToolCallRepetitionGuard(host, tctx, toolCalls);
  if (repetitionOutcome) return repetitionOutcome;

  const split = splitToolBatch(host, loopCtx, toolCalls);
  const { spawnCalls } = split;
  let regularCalls = split.regularCalls;
  // Hoisted: a deferred retry must survive the regular-calls block and fire
  // after the spawn phase below.
  let postBatch: PostToolBatchOutcome | null = null;

  if (regularCalls.length > 0) {
    const guarded = await guardAndExecuteBatch(host, tctx, split, content);
    if (guarded.outcome) return guarded.outcome;
    regularCalls = guarded.guardAndRun.regularCalls;
    const recorded = await recordBatchAndRunEffects(
      host,
      tctx,
      guarded.guardAndRun,
      spawnCalls,
      content
    );
    if (recorded.outcome) return recorded.outcome;
    postBatch = recorded.postBatch;
  }

  if (spawnCalls.length > 0) {
    await runSpawnSubAgentsPhase(host, tctx, spawnCalls);
  }

  // Spawns ran and their results landed; now a retry deferred by same-batch
  // spawns speaks instead of being silently abandoned after its charge.
  if (postBatch?.deferredRetry) {
    return retryAfterRecovery(postBatch.deferredRetry);
  }

  finishToolTurn(host);
  return continueAfterProgress(
    regularCalls.length > 0 ? "tool_batch_executed" : "subagents_spawned"
  );
}

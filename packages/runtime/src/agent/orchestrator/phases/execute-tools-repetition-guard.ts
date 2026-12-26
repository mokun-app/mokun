/**
 * execute-tools sub-phase: post-tool-call loop bookkeeping (resetting
 * per-submit recovery budgets) and the exact-repeat
 * repetition guard. Runs once the turn is known to have requested tools.
 * See `runExecuteToolsPhase` for the overall phase spine.
 */

import { isBrowserQaToolName } from "../../qa-gate.js";
import { shouldOfferWebCollectionLoopRecovery } from "../web-collection-policy.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { toolCallSignature } from "../../dialect/stream-accumulator.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import { IDENTICAL_CALL_WARN_LIMIT, OBSERVATION_STALL_STEER_LIMIT } from "./loop-guard-budgets.js";
import {
  resultTimedOutWaiting,
  toolCallObservesLiveState
} from "../../../tools/tool-effects-read-only.js";
import { HARNESS_STOP_LOOP_EXHAUSTED } from "../../../display-catalog/harness-stop.js";
import { verificationOptOut } from "./completion-verification.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import { renderHarnessAnswer } from "../../airlock/outcome-renderer.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { TRANSPORT_STREAM_RECOVERY_BUDGET_KEY } from "../stream-transport-recovery.js";
import { buildToolCycleRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import type { ExecutePhaseHost } from "./phase-hosts.js";

/**
 * A tool batch is progress: it refunds the windows of the stream-level
 * recoveries that only count turns in a row. Their absolute ceilings stay
 * charged, and the repetition banner counts per submit (`streamRepetitionStrikes`),
 * so a refund never re-banners the user.
 */
export function applyPostToolCallBookkeeping(
  host: Pick<OrchestratorHost, "loopGuard" | "resetSubmitRecoveryBudget">
): void {
  host.loopGuard.recordTurn(true);
  host.resetSubmitRecoveryBudget("reasoning_only");
  host.resetSubmitRecoveryBudget("empty_response");
  host.resetSubmitRecoveryBudget("stream_repetition");
  host.resetSubmitRecoveryBudget(TRANSPORT_STREAM_RECOVERY_BUDGET_KEY);
}

/**
 * Leave the rejection where the model can see it — one `tool` message per call
 * that this guard refused to run.
 *
 * The assistant message carrying `tool_calls` is written with NO `content`
 * (`execute-tools.ts`), so a `retry_turn` that answers none of those calls
 * leaves an orphan: `history-message-sanitizer.ts` strips the `tool_calls` and,
 * finding the message empty, drops it entirely. The guard would then tell the
 * model "you repeated this call 3 times" while the history contains ZERO of
 * those calls — steering against a state the model cannot observe.
 *
 * `applyPolicyGuard` already does exactly this for pre-guard blocks; this is the
 * same contract for the post-batch guards.
 */
function recordGuardRejectionInHistory(
  host: Pick<OrchestratorHost, "eventEmitter" | "history" | "id">,
  toolCalls: readonly ProviderToolCall[],
  message: string
): void {
  for (const tc of toolCalls) {
    host.history.addMessage({ role: "tool", tool_call_id: tc.id, content: message });
    // The client's step for the call was opened with the turn: it settles with the rejection.
    host.eventEmitter.emit({
      type: "tool_result",
      orchestratorId: host.id,
      toolName: tc.function.name,
      toolCallId: tc.id,
      arguments: tc.function.arguments,
      output: message
    });
  }
}

type RepetitionVerdict = ReturnType<OrchestratorHost["loopGuard"]["checkRepetition"]>;

type IdenticalCallLoopHost = RunControlHost &
  Parameters<typeof stopWithAnswer>[0] &
  Pick<
    OrchestratorHost,
    "eventEmitter" | "history" | "id" | "loopGuard" | "recordRecovery" | "registry"
  > &
  Pick<ExecutePhaseHost, "invokeLoopRecovery" | "maxLoopRecoveries"> &
  SubmitCountersHost<"loopRecoveryCount" | "noteLoopRecovery">;

/** The exact same call again past the abort threshold: router-diagnosed recovery. */
async function recoverIdenticalCallLoop(
  host: IdenticalCallLoopHost,
  tctx: TurnContext,
  toolCalls: readonly ProviderToolCall[],
  rep: RepetitionVerdict
): Promise<TurnOutcome> {
  const { role, loopCtx } = tctx;
  const stuckTool = toolCalls.map((tc) => tc.function.name).join(", ");
  const loopRecovery = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: stuckTool,
      causeCode: "identical_tool_call",
      budgetKey: "loop_global",
      cause: "the exact same tool call and arguments repeated",
      remedy: "ask the recovery router for a different approach",
      scope: "submit"
    },
    host.maxLoopRecoveries
  );
  host.submitCounters.noteLoopRecovery(loopRecovery.attempt);
  const rejectBatch = () =>
    recordGuardRejectionInHistory(
      host,
      toolCalls,
      renderHarnessAnswer({
        status: "not_run",
        code: "repeated_call_rejected",
        fields: { count: rep.count },
        body: "This exact call with these exact arguments was rejected. Change approach."
      })
    );
  if (!loopRecovery.allowed) {
    rejectBatch();
    return stopWithAnswer(
      host,
      tctx,
      HARNESS_STOP_LOOP_EXHAUSTED(loopRecovery.limit, stuckTool),
      "loop_exhausted",
      verificationOptOut("harness_stop")
    );
  }
  host.eventEmitter.emit({
    type: "tool_call",
    orchestratorId: host.id,
    toolName: "loop_recovery",
    toolCallId: `recovery-${host.submitCounters.loopRecoveryCount}`,
    arguments: "{}"
  });
  const recovery = await host.invokeLoopRecovery(
    stuckTool,
    "The agent repeated the exact same tool call with identical arguments.",
    role
  );
  const mode = buildToolCycleRecoveryMode(
    recovery,
    toolCalls.map((tc) => tc.function.name),
    !shouldOfferWebCollectionLoopRecovery({
      hasWebFetchTool: host.registry.has("web_fetch"),
      webIntent: loopCtx.taskHarness.webIntent,
      usesBrowserQaTool: toolCalls.some((tc) => isBrowserQaToolName(tc.function.name))
    }),
    toolCalls.map(toolCallSignature)
  );
  setStructuredRunControl(host, "recovery-mode", { kind: "recovery-mode", mode }, { ttlTurns: 3 });
  rejectBatch();
  host.loopGuard.reset();
  return retryAfterRecovery(loopRecovery);
}

type IdenticalCallWarnHost = RunControlHost &
  Pick<OrchestratorHost, "eventEmitter" | "history" | "id" | "loopGuard" | "recordRecovery">;

/** The exact same call at the warn threshold: hand back its previous result and require a different call. */
function warnIdenticalCall(
  host: IdenticalCallWarnHost,
  loopCtx: TurnContext["loopCtx"],
  toolCalls: ProviderToolCall[],
  rep: RepetitionVerdict
): TurnOutcome | null {
  const warnRecovery = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: toolCalls.map((tc) => tc.function.name).join(", "),
      causeCode: "identical_tool_call_warn",
      budgetKey: "identical_tool_call_warn",
      cause: "the exact same tool call and arguments repeated (warn threshold)",
      remedy: "hand back the previous result and require a different call",
      scope: "submit"
    },
    IDENTICAL_CALL_WARN_LIMIT
  );
  // Budget spent: let the call run — the abort threshold (loop_global) still bounds it.
  if (!warnRecovery.allowed) return null;
  // Hand the model back what the repeated call actually returned. A model
  // usually repeats a call because it never registered the answer, so
  // "here is the result you already have" ends the loop where a bare "stop"
  // just makes it try the same thing once more with different wording.
  const previousResult = host.loopGuard.previousResultSummary(toolCalls);
  const mode = buildToolCycleRecoveryMode(
    `You repeated the exact same tool call ${rep.count} times.${previousResult ? ` The last result was: ${previousResult}` : ""}`,
    toolCalls.map((tc) => tc.function.name),
    true,
    toolCalls.map(toolCallSignature)
  );
  setStructuredRunControl(
    host,
    "recovery-mode",
    { kind: "recovery-mode", mode },
    { oneShot: true }
  );
  recordGuardRejectionInHistory(
    host,
    toolCalls,
    renderHarnessAnswer({
      status: "not_run",
      code: "repeated_call",
      fields: { count: rep.count },
      ...(previousResult ? { body: `Previous result: ${previousResult}` } : {})
    })
  );
  return retryAfterRecovery(warnRecovery);
}

export type RepetitionGuardHost = IdenticalCallLoopHost & IdenticalCallWarnHost;

/**
 * Detects the exact-same-tool-call repetition loop (escalating warn →
 * router-diagnosed recovery).
 */
export async function checkToolCallRepetitionGuard(
  host: RepetitionGuardHost,
  tctx: TurnContext,
  toolCalls: ProviderToolCall[]
): Promise<TurnOutcome | null> {
  const rep = host.loopGuard.checkRepetition(toolCalls, batchObservesLiveState(toolCalls));
  if (rep.shouldAbort) return recoverIdenticalCallLoop(host, tctx, toolCalls, rep);
  if (rep.shouldWarn) return warnIdenticalCall(host, tctx.loopCtx, toolCalls, rep);
  return null;
}

/** Every call of the batch observes state that changes on its own (`observesLiveState`). */
export function batchObservesLiveState(toolCalls: readonly ProviderToolCall[]): boolean {
  return (
    toolCalls.length > 0 &&
    toolCalls.every(
      (tc) => toolCallObservesLiveState(tc.function.name, tc.function.arguments) !== undefined
    )
  );
}

type ObservationResult = { name: string; content: string };

/**
 * After a live-state batch ran: a changed result is progress, a full-timeout
 * wait is never a repeat, and the same result again earns one steer carrying
 * that result — a note after the call, not a rejection of it.
 */
export function judgeObservationBatch(
  host: IdenticalCallWarnHost,
  loopCtx: TurnContext["loopCtx"],
  toolCalls: readonly ProviderToolCall[],
  results: readonly ObservationResult[]
): void {
  if (!batchObservesLiveState(toolCalls)) return;
  const raw = results.map((row) => row.content).join("\n");
  const waited = toolCalls.some(
    (tc) => toolCallObservesLiveState(tc.function.name, tc.function.arguments) === "wait"
  )
    ? results.some((row) => resultTimedOutWaiting(row.content))
    : false;
  const verdict = host.loopGuard.recordObservation([...toolCalls], raw, waited);
  if (!verdict.steer) return;
  const steer = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: toolCalls.map((tc) => tc.function.name).join(", "),
      causeCode: "observation_stalled",
      budgetKey: "observation_stalled",
      cause: "a live-state observation returned the same result again",
      remedy: "act on the unchanged state instead of observing it again",
      scope: "submit"
    },
    OBSERVATION_STALL_STEER_LIMIT
  );
  if (!steer.allowed) return;
  const mode = buildToolCycleRecoveryMode(
    `This observation returned the same result ${verdict.repeats} times in a row, so waiting or polling it again will not change it. Act on what it shows, or observe something else.`,
    toolCalls.map((tc) => tc.function.name),
    true,
    toolCalls.map(toolCallSignature)
  );
  setStructuredRunControl(
    host,
    "recovery-mode",
    { kind: "recovery-mode", mode },
    { oneShot: true }
  );
}

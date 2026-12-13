/**
 * The `verifying` + `completing` phases of a turn without tool calls (the
 * final-answer path).
 *
 * Called by `execute-tools.ts` when a turn produced zero tool calls: the
 * final-turn gate pipeline (`finalize-turn-gate-pipeline.ts`: text-only-tool-plan
 * detours, web-collection redirect), the attachment-evidence check, and the
 * "genuine final response" completion signal. The completion gates that run
 * after those — deliverable fidelity and the combined QA gate — live in
 * `finalize-turn-qa-gate.ts`.
 */

import { runDoneAttemptChecksGate, type DoneCheckHost } from "./finalize-turn-done-checks.js";
import { completeAbortedTurn } from "./abort-summary.js";
import { runStopHookGate, type StopHookHost } from "./finalize-turn-stop-hook.js";
import { isSubstantialAssistantAnswer, resolveFinalDeliverText } from "../empty-turn-policy.js";
import { attachmentEvidenceRecoveryMessage } from "../../attachment-evidence-directive.js";
import type { RecoveryEvent } from "../recovery-engine.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import { applyTaskBudgetObservation } from "./task-budget-observe.js";
import { runCompletionGates, type CompletionGateHost } from "./finalize-turn-qa-gate.js";
import {
  requiresFinalVerificationTier,
  noFinalVerificationOptOut,
  verificationOptOut
} from "./completion-verification.js";
import { shouldEnforceStructuralYieldGate } from "./finalize-turn-open-work.js";
import { completeTurn, continueAfterProgress, retryAfterRecovery } from "./complete-turn.js";
import { drainSteeredUserInput } from "./assemble-request-steer.js";
import type { RunControlHost } from "../run-controls.js";
import {
  findUnreadAttachmentTargets,
  seedAttachmentEvidence
} from "./finalize-turn-attachment-evidence.js";
import {
  keepVisibleAnswerAndContinue,
  rollbackAssistantTurnOutput,
  type DiscardHost,
  type FinalizedAnswer
} from "./finalize-turn-discard.js";
import {
  buildTextOnlyGateContext,
  recoverTextOnlyAssistantTurn,
  runFinalTurnGates,
  type TextOnlyRecoveryHost
} from "./finalize-turn-gate-pipeline.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

type SteerAbsorbHost = RunControlHost &
  Pick<
    OrchestratorHost,
    "emitTurnEndedToClient" | "hasSteerMessages" | "takeSteerMessages" | "untrustedContentLedger"
  >;

type UnreadAttachmentsHost = RunControlHost &
  Pick<
    OrchestratorHost,
    | "discardVisibleAssistantTurn"
    | "emitTurnEndedToClient"
    | "recordRecovery"
    | "responseMode"
    | "workspaceRoot"
  > &
  SubmitInputHost<"attachmentEvidenceTargets">;

type ClientCommitHost = Pick<
  OrchestratorHost,
  "emitTurnEndedToClient" | "id" | "responseMode" | "traceRecorder" | "transitionTurn" | "turnState"
> &
  SubmitInputHost<"traceSubmitId">;

type CompletionTierHost = CompletionGateHost &
  DoneCheckHost &
  StopHookHost &
  ClientCommitHost &
  DiscardHost &
  SubmitCountersHost<"loopRecoveryCount">;

/** Everything the final-answer path reads: the gate pipeline, the completion tier and the client commit. */
export type CommitAnswerHost = CompletionTierHost &
  TextOnlyRecoveryHost &
  SteerAbsorbHost &
  UnreadAttachmentsHost &
  Parameters<typeof applyTaskBudgetObservation>[0] &
  Parameters<typeof buildTextOnlyGateContext>[0] &
  Pick<
    OrchestratorHost,
    "finalQaGateMode" | "loopGuard" | "resetSubmitRecoveryBudget" | "unresolvedPartialDeliverables"
  >;

/**
 * Takes an assistant text answer into history and runs it through the final-answer
 * gates — the one door a plain text-only turn and a turn closed by its
 * presentation-only batch (`batchClosesTurn`) both pass.
 *
 * `clientCommitted`: the user already sees this text because it rode the tool
 * turn's `turn_ended`, so delivery must not commit it a second time. History
 * still needs it: a tool turn's pre-tool prose is never written there.
 */
export async function commitAnswerAndFinalize(
  host: CommitAnswerHost,
  tctx: TurnContext,
  content: string,
  reasoningContent: string | undefined,
  clientCommitted: boolean
): Promise<TurnOutcome> {
  tctx.loopCtx.output.setAwaitingClientCommit(!clientCommitted);
  host.history.dropTrailingNoThinkAnchor();
  host.history.addMessage({
    role: "assistant",
    content,
    ...(reasoningContent && !clientCommitted ? { reasoning_content: reasoningContent } : {})
  });
  return runFinalizeTurnPhase(host, tctx, content, reasoningContent);
}

/** Runs the final-answer gate pipeline. Always returns `retry_turn` or `complete`. */
async function runFinalizeTurnPhase(
  host: CommitAnswerHost,
  tctx: TurnContext,
  content: string,
  reasoningContent: string | undefined
): Promise<TurnOutcome> {
  const { loopCtx } = tctx;

  // Meter only — never returns a halt outcome (loop detection owns stuck runs).
  applyTaskBudgetObservation(host, tctx);

  const answer: FinalizedAnswer = { text: content.trim(), reasoningContent };
  host.loopGuard.recordTurn(false);
  if (answer.text.length > 0) {
    host.resetSubmitRecoveryBudget("reasoning_only");
  }
  const steered = await absorbSteeredInput(host, tctx, answer);
  if (steered) return steered;
  seedAttachmentEvidence(host, loopCtx);
  if (answer.text.length > 0) {
    host.loopGuard.clearTrulyEmptyStreak();
  }
  if (isForcedToolChatAnswer(host, tctx, answer)) {
    // execute-tools already emitted turn_ended only for tool turns; text-only
    // deferred commit settles here (answer-commit plane).
    return settleClientAnswerCommit(
      host,
      tctx,
      answer,
      "forced_tool_chat_answer",
      verificationOptOut("chat_mode_no_writes")
    );
  }

  const history = host.history.getHistory();
  const gateCtx = buildTextOnlyGateContext(host, tctx, answer, history);

  const gate = runFinalTurnGates(host, tctx, answer, gateCtx);
  if (gate.kind === "retry") return retryAfterRecovery(gate.recovery);
  // A phrase-triggered deliver must not skip structural yield (open todos /
  // unfinished slices) or host verification: either plane armed falls through
  // to the completion gates.
  if (
    gate.kind === "deliver" &&
    !requiresFinalVerificationTier(host, loopCtx) &&
    !shouldEnforceStructuralYieldGate(host, loopCtx)
  ) {
    return settleClientAnswerCommit(
      host,
      tctx,
      answer,
      "final_turn_gate_deliver",
      verificationOptOut(noFinalVerificationOptOut(host.responseMode))
    );
  }

  const attachmentRecovery = await recoverUnreadAttachments(
    host,
    tctx,
    answer,
    gateCtx.signals.endsWithQuestion
  );
  if (attachmentRecovery) return retryAfterRecovery(attachmentRecovery);

  return runCompletionTier(host, tctx, answer);
}

/** Completion gates, Done checks and the Stop hook, then the genuine final response. */
async function runCompletionTier(
  host: CompletionTierHost,
  tctx: TurnContext,
  answer: FinalizedAnswer
): Promise<TurnOutcome> {
  const discardCurrentAssistantTurn = (
    auditCode?: string,
    options?: { recommitted?: boolean }
  ): boolean =>
    rollbackAssistantTurnOutput(host, tctx, answer, {
      kind: "completion_gate",
      auditCode,
      ...(options?.recommitted ? { recommitted: true } : {})
    });
  const gateOptions = {
    host,
    tctx,
    discardCurrentAssistantTurn,
    assistantText: answer.text
  };

  const completionGates = await runCompletionGates(gateOptions);
  if (completionGates.kind !== "gates_passed") return completionGates;
  const doneChecksOutcome = await runDoneAttemptChecksGate(gateOptions);
  if (doneChecksOutcome) return doneChecksOutcome;
  // A Stop during the done checks makes them fail open; the run is still cancelled.
  if (tctx.abortSignal.aborted) return completeAbortedTurn(host, tctx, answer.text);
  const stopHookOutcome = await runStopHookGate(gateOptions);
  if (stopHookOutcome) return stopHookOutcome;

  return settleClientAnswerCommit(
    host,
    tctx,
    answer,
    "genuine_final_response",
    completionGates.evidence,
    completionGates.deliveryText
  );
}

/**
 * A message the user steered in while this answer streamed joins the run here,
 * not after the completion gates as a new submit: the answer stays
 * (append-only), the steer follows it, and the model continues with both.
 */
async function absorbSteeredInput(
  host: SteerAbsorbHost,
  tctx: TurnContext,
  answer: FinalizedAnswer
): Promise<TurnOutcome | null> {
  if (!host.hasSteerMessages?.()) return null;
  keepVisibleAnswerAndContinue(host, tctx, answer, undefined);
  if ((await drainSteeredUserInput(host)) > 0) return continueAfterProgress("user_input_steered");
  return null;
}

/**
 * A chat turn that was forced to call a tool but answered substantially is
 * delivered — except around the fail-closed fidelity airlock: an unresolved
 * partial deliverable sends even this answer through the completion gates.
 */
function isForcedToolChatAnswer(
  host: Pick<OrchestratorHost, "responseMode" | "unresolvedPartialDeliverables">,
  tctx: TurnContext,
  answer: FinalizedAnswer
): boolean {
  return (
    host.responseMode === "chat" &&
    tctx.forceRequiredToolChoiceThisTurn &&
    isSubstantialAssistantAnswer(answer.text) &&
    host.unresolvedPartialDeliverables.size === 0
  );
}

/**
 * Attachment evidence: the file is in uploads/, and analysing it without
 * reading it is a fidelity bug. Skipped when DOC_CONTEXT / vision already
 * covered the path. One nudge per submit; a question to the user is a yield
 * (`FinalTurnSignals.endsWithQuestion`).
 */
export async function recoverUnreadAttachments(
  host: UnreadAttachmentsHost,
  tctx: TurnContext,
  answer: FinalizedAnswer,
  endsWithQuestion: boolean
): Promise<RecoveryEvent | null> {
  const { loopCtx } = tctx;
  if (
    endsWithQuestion ||
    host.responseMode !== "chat" ||
    loopCtx.notes.has("attachment_evidence") ||
    loopCtx.attachmentEvidencePaths.length === 0
  ) {
    return null;
  }
  const unread = await findUnreadAttachmentTargets(host, loopCtx);
  if (unread.length === 0) return null;
  // Own budget key: the narrated-plan class spends `text_only_tool_plan`, and a
  // shared limit of 1 would let it swallow this nudge. Latch only once it fires.
  const recovery = recoverTextOnlyAssistantTurn(
    host,
    tctx,
    answer,
    attachmentEvidenceRecoveryMessage(unread),
    "attachment_evidence_unread",
    "attachment_evidence_unread"
  );
  if (recovery) loopCtx.notes.mark("attachment_evidence");
  return recovery;
}

/** Emits the client commit when this text-only turn deferred `turn_ended`, then completes the turn. */
function settleClientAnswerCommit(
  host: ClientCommitHost,
  tctx: TurnContext,
  answer: FinalizedAnswer,
  reason: string,
  verification: Parameters<typeof completeTurn>[2]["verification"],
  deliveryText?: string
) {
  const { loopCtx } = tctx;
  const deliverText =
    deliveryText ??
    resolveFinalDeliverText(
      answer.text,
      loopCtx.filesModifiedThisSession.keys(),
      host.responseMode
    );
  const awaiting = loopCtx.output.answerAwaitingClientCommit;
  if (awaiting) loopCtx.output.setAwaitingClientCommit(false);
  const needsAppend = deliverText.length > 0 && !loopCtx.output.totalOutput.trim();
  const emitDelivery = deliveryText !== undefined || awaiting || needsAppend;
  return completeTurn(host, tctx, {
    emitTurnEnded: emitDelivery,
    ...(emitDelivery
      ? {
          content: deliverText,
          appendToOutput: deliveryText === undefined ? needsAppend : false,
          ...(answer.reasoningContent ? { reasoningContent: answer.reasoningContent } : {})
        }
      : {}),
    reason,
    verification
  });
}

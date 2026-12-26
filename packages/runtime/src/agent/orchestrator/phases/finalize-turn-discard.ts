/**
 * Taking back (or keeping) a text-only assistant answer when a final-turn
 * gate wants more work. One owner for the bookkeeping every discard shares:
 * the client event, the answer-commit latch and the run's output ledger.
 */

import {
  isInvalidOutputDiscardCode,
  isSoftContinueDiscardCode
} from "../../turn/run/answer-commit-policy.js";
import type { OrchestratorHost, TurnContext } from "./types.js";

/** The answer a text-only turn produced, as the finalize phase sees it. */
export interface FinalizedAnswer {
  /** Trimmed assistant text. */
  readonly text: string;
  readonly reasoningContent: string | undefined;
}

export type DiscardHost = Pick<
  OrchestratorHost,
  "history" | "discardVisibleAssistantTurn" | "emitTurnEndedToClient"
>;

/**
 * A gate wants more work after this text-only answer. What the user already
 * watched stream stays: commit it as an intermediate message, keep it in
 * history (append-only — the model reads its answer next to the gate's
 * note), and let the next turn continue below it. Returns false when the
 * answer must be taken back instead: invalid output, nothing visible, or
 * an answer that was already committed.
 */
export function keepVisibleAnswerAndContinue(
  host: Pick<OrchestratorHost, "emitTurnEndedToClient">,
  tctx: Pick<TurnContext, "loopCtx">,
  answer: FinalizedAnswer,
  auditCode: string | undefined
): boolean {
  const { loopCtx } = tctx;
  if (!loopCtx.output.answerAwaitingClientCommit || answer.text.length === 0) return false;
  if (isInvalidOutputDiscardCode(auditCode)) return false;
  // Delivered text stays part of the run's output, like any committed turn.
  host.emitTurnEndedToClient(answer.text, answer.reasoningContent, []);
  loopCtx.output.setAwaitingClientCommit(false);
  return true;
}

/**
 * - `text_only_retry`: a gate rejected the answer before completion. The
 *   stored assistant text turn is dropped from history and the client event
 *   is silent when the draft was never committed or the code is a soft
 *   continue.
 * - `completion_gate`: a completion gate sends the run back to work. History
 *   keeps the answer; the client event is silent only for a draft that was
 *   never committed (soft codes only when `recommitted` is false — a
 *   recommitted answer is withdrawn visibly).
 */
export type AssistantTurnRollbackKind = "text_only_retry" | "completion_gate";

export interface AssistantTurnRollback {
  readonly kind: AssistantTurnRollbackKind;
  readonly auditCode: string | undefined;
  /** The gate expected a tool call next; `forcedToolChoice` records whether it was already required. */
  readonly expectedToolCall?: { readonly forcedToolChoice: boolean };
  /** The answer was already shown and committed again by the gate itself. */
  readonly recommitted?: boolean;
}

/**
 * Rolls back this turn's assistant output. Returns false when the visible
 * answer was kept instead (see `keepVisibleAnswerAndContinue`) and nothing
 * was taken back.
 */
export function rollbackAssistantTurnOutput(
  host: DiscardHost,
  tctx: Pick<
    TurnContext,
    "loopCtx" | "totalOutputBeforeTurn" | "lastSubstantialDeliverableBeforeTurn"
  >,
  answer: FinalizedAnswer,
  rollback: AssistantTurnRollback
): boolean {
  const { loopCtx } = tctx;
  const { kind, auditCode } = rollback;
  const recommitted = rollback.recommitted === true;
  if (!recommitted && keepVisibleAnswerAndContinue(host, tctx, answer, auditCode)) return false;
  if (kind === "text_only_retry") host.history.dropLastAssistantTextTurn();
  const awaiting = loopCtx.output.answerAwaitingClientCommit;
  const soft = isSoftContinueDiscardCode(auditCode);
  host.discardVisibleAssistantTurn(
    undefined,
    resolveDiscardAudit(rollback, answer, awaiting),
    kind === "text_only_retry" ? awaiting || soft : awaiting && (soft || !recommitted),
    recommitted
  );
  if (awaiting) loopCtx.output.setAwaitingClientCommit(false);
  loopCtx.output.restore({
    totalOutput: tctx.totalOutputBeforeTurn,
    lastSubstantialDeliverable: tctx.lastSubstantialDeliverableBeforeTurn
  });
  return true;
}

function resolveDiscardAudit(
  rollback: AssistantTurnRollback,
  answer: FinalizedAnswer,
  awaiting: boolean
): Parameters<OrchestratorHost["discardVisibleAssistantTurn"]>[1] {
  const { auditCode, expectedToolCall, kind } = rollback;
  if (!auditCode) return awaiting ? { code: "uncommitted_draft_retry" } : undefined;
  return {
    code: auditCode,
    contentChars: answer.text.length,
    reasoningChars: answer.reasoningContent?.length ?? 0,
    // The completion gate states "no tool call expected"; a text-only retry
    // states it only when the gate demands one.
    ...(expectedToolCall
      ? { expectedToolCall: true, forcedToolChoice: expectedToolCall.forcedToolChoice }
      : kind === "completion_gate"
        ? { expectedToolCall: false }
        : {})
  };
}

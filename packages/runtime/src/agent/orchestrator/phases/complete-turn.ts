/**
 * Single end-of-turn funnel for every `{ kind: "complete" }` return.
 *
 * Separate end paths would each combine `turn_ended`, `completedNormally`,
 * output counters, and turn-state transitions differently: a genuine answer at
 * maxTurns would look "blocked", an empty-response fallback would never close
 * the UI turn. The task-budget meter never completes the turn.
 *
 * Rule: no phase returns `{ kind: "complete" }` without going through here.
 * Paths that already emitted `turn_ended` (execute-tools, finishVisibleChatTurn)
 * pass `emitTurnEnded: false`.
 */

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { RecoveryEvent } from "../../turn/run/recovery-engine.js";
import { truncate } from "../../../utils/text-utils.js";
import { isSubstantialAssistantAnswer } from "../empty-turn-policy.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { RunOutputState } from "../loop-turn/loop-turn-output-state.js";
import { resolveTurnEnding } from "../turn-ending.js";
import type { VerificationEvidence } from "./completion-verification.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

const MAX_OUTPUT = 200_000; // @provenance cap

/** Appends a delivered answer to the run's output, capped at {@link MAX_OUTPUT}. */
export function appendRunOutput(
  loopCtx: { readonly output: Pick<RunOutputState, "totalOutput" | "append"> },
  text: string
): void {
  const remaining = MAX_OUTPUT - loopCtx.output.totalOutput.length;
  if (remaining <= 0) return;
  const chunk = truncate(text, remaining, "");
  loopCtx.output.append(chunk.endsWith("\n") ? chunk : `${chunk}\n`);
}

declare const COMPLETED: unique symbol;
/** Proof-of-funnel: only completeTurn() can produce this. */
export type CompletedTurn = { kind: "complete"; [COMPLETED]: true };

const RETRY = Symbol("retry");

/** Real work that justifies another model call without spending a budget. */
export type ProgressReason = "tool_batch_executed" | "subagents_spawned" | "user_input_steered";

export type RetryCause =
  | { kind: "progress"; reason: ProgressReason }
  | { kind: "recovery"; budgetKey: string; attempt: number; limit: number };

/** A retry that was either productive or explicitly authorized by a finite budget. */
export type RetryTurn = { readonly kind: "retry_turn"; readonly [RETRY]: RetryCause };

export const MAX_RECOVERY_LIMIT = 64; // @provenance cap

function brandedRetry(cause: RetryCause): RetryTurn {
  return Object.defineProperty({ kind: "retry_turn" }, RETRY, {
    configurable: false,
    enumerable: false,
    value: cause,
    writable: false
  }) as RetryTurn;
}

/**
 * A continuation that needs no recovery budget: tools or sub-agents ran, or the
 * user steered a new message into the run (`user_input_steered`).
 */
export function continueAfterProgress(reason: ProgressReason): RetryTurn {
  return brandedRetry({ kind: "progress", reason });
}

export function retryAfterRecovery(event: RecoveryEvent): RetryTurn {
  if (!event.allowed) throw new Error(`Cannot retry after denied recovery: ${event.budgetKey}`);
  if (!Number.isFinite(event.limit) || event.limit <= 0 || event.limit > MAX_RECOVERY_LIMIT) {
    throw new Error(`Recovery limit out of bounds: ${event.limit}`);
  }
  return brandedRetry({
    kind: "recovery",
    budgetKey: event.budgetKey,
    attempt: event.attempt,
    limit: event.limit
  });
}

export function retryCause(retry: RetryTurn): RetryCause {
  return retry[RETRY];
}

export type CompleteTurnOutcome = "normal" | "blocked" | "aborted";

export interface CompleteTurnOptions {
  /**
   * - `normal` — successful finish; sets `completedNormally`.
   * - `blocked` — harness soft-stop; sets `completedNormally` so max-turns
   *   does not also fire, and marks `runBlocked`.
   * - `aborted` — cancel mid-stream; does NOT set `completedNormally`.
   */
  outcome?: CompleteTurnOutcome;
  /** Transition reason for blocked / completing. */
  reason?: string;
  /**
   * When true (default for normal/blocked when `content` is set), emit
   * `turn_ended`. Pass false when execute-tools or finishVisibleChatTurn
   * already emitted it for this turn.
   */
  emitTurnEnded?: boolean;
  /** Client-visible turn_ended content. */
  content?: string;
  reasoningContent?: string;
  toolCalls?: ProviderToolCall[];
  /**
   * Append `content` to `totalOutput`. Defaults to true when emitting a
   * non-empty turn_ended. Pass false when the caller already counted the
   * streamed draft (including a blocked status that preserves it as context).
   */
  appendToOutput?: boolean;
  /**
   * Restore counters after a discard+recommit (steer-accepted Done). When
   * set, replaces totalOutput / lastSubstantialDeliverable before other
   * bookkeeping.
   */
  restoreCounters?: {
    totalOutput: string;
    lastSubstantialDeliverable: string;
  };
  /**
   * Proof the verification tier ran, or an enumerable opt-out.
   * Required on every call.
   */
  verification: VerificationEvidence;
  /**
   * Transition the turn state machine. Default: blocked→`blocked`,
   * normal→leave for run-loop's completing/completed (unless `reason`
   * asks for `completing`).
   */
  transition?: "blocked" | "completing" | "none";
}

/**
 * Complete a harness stop with one authoritative status.
 *
 * A blocked outcome cannot safely reuse an uncommitted model answer: the draft
 * may claim "complete" or "verified" while the harness has contrary evidence.
 * Detecting that contradiction from free-form multilingual prose is brittle,
 * so the invariant is structural: the canonical stop is first, while useful
 * model detail is retained only under an explicit non-authoritative label.
 */
export function stopWithAnswer(
  host: Pick<
    OrchestratorHost,
    "emitTurnEndedToClient" | "history" | "id" | "traceRecorder" | "transitionTurn" | "turnState"
  > &
    SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext,
  stopText: string,
  reason: string,
  verification: VerificationEvidence,
  answerDraft: string = tctx.loopCtx.output.lastSubstantialDeliverable
): CompletedTurn {
  const draft = answerDraft.trim();
  const content = draft
    ? [
        stopText,
        "",
        "---",
        "",
        "**Unverified model progress report (preserved for context; not a completion or verification claim):**",
        "",
        draft
      ].join("\n")
    : stopText;
  host.history.addMessage({ role: "assistant", content: stopText });
  // The stop publishes the draft itself, so no answer is left waiting for its commit.
  tctx.loopCtx.output.setAwaitingClientCommit(false);
  return completeTurn(host, tctx, {
    outcome: "blocked",
    content,
    appendToOutput: true,
    restoreCounters: {
      totalOutput: "",
      lastSubstantialDeliverable: ""
    },
    reason,
    verification
  });
}

/**
 * Settle end-of-turn bookkeeping and return `{ kind: "complete" }`.
 */
export function completeTurn(
  host: Pick<
    OrchestratorHost,
    "emitTurnEndedToClient" | "id" | "traceRecorder" | "transitionTurn" | "turnState"
  > &
    SubmitInputHost<"traceSubmitId">,
  tctx: TurnContext,
  options: CompleteTurnOptions
): CompletedTurn {
  const outcome = options.outcome ?? "normal";
  const { loopCtx } = tctx;
  const verification = options.verification;

  host.traceRecorder?.record({
    type: "state_transition",
    submitId: host.submitInput.traceSubmitId,
    agentId: host.id,
    from: host.turnState.current,
    to: host.turnState.current,
    valid: true,
    reason:
      verification.tier === "gates_ran"
        ? "verification_evidence:gates_ran"
        : `verification_evidence:opt_out:${verification.reason}`
  });

  if (options.restoreCounters) {
    loopCtx.output.restore(options.restoreCounters);
  }

  const content = options.content;
  const emitTurnEnded = options.emitTurnEnded ?? (outcome !== "aborted" && content !== undefined);

  if (emitTurnEnded) {
    const text = content ?? "";
    // The one place a stop gets its language-free code (and the answer its
    // harness blocks): decoded from the canonical stop line the producer put
    // first (`stopWithAnswer`) and from the still-open note this run wrote.
    const ending = resolveTurnEnding(text, {
      blocked: outcome === "blocked",
      openWorkNote: loopCtx.steering.openWorkAcceptedNote,
      notes: loopCtx.deliveryNotes
    });
    host.emitTurnEndedToClient(text, options.reasoningContent, options.toolCalls ?? [], ending);
    const shouldAppend = options.appendToOutput ?? text.trim().length > 0;
    if (shouldAppend && text) appendRunOutput(loopCtx, text);
    const trimmed = text.trim();
    if (trimmed && isSubstantialAssistantAnswer(trimmed)) {
      loopCtx.output.setDeliverable(trimmed);
    }
  }

  // Aborted runs must NOT look "completed normally" — run-loop classifies
  // them as cancelled. Blocked soft-stops DO set the flag so the max-turns
  // gate (which keys off `!completedNormally`) does not double-fire.
  if (outcome !== "aborted") {
    loopCtx.output.markCompleted();
  }

  if (outcome === "blocked") {
    tctx.runBlocked = true;
  }

  const transition = options.transition ?? (outcome === "blocked" ? "blocked" : "none");

  if (transition === "blocked") {
    host.transitionTurn("blocked", options.reason ?? "run_blocked");
  } else if (transition === "completing" && !host.turnState.isTerminal()) {
    host.transitionTurn("completing", options.reason ?? "turn_complete");
  }

  return { kind: "complete" } as CompletedTurn;
}

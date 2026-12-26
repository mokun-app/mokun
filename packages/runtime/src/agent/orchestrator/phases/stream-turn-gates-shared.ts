import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { OwnerCallbacksHost } from "../host-owner-callbacks.js";
import {
  HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED,
  type StreamStopCause
} from "../../../display-catalog/harness-stop.js";
import { contextFullError } from "./assemble-request-window-floor.js";
import { hasUsefulCompletionRoom } from "../../turn/provider-limits/provider-payload-policy.js";
import { completeTurn, retryAfterRecovery, type RetryTurn } from "./complete-turn.js";
import type { RecoveryEvent } from "../../turn/run/recovery-engine.js";
import type { TurnDiscardAudit } from "../chat-draft-presentation.js";
import type { DiscardReason } from "../../turn/run/discard-reason.js";
import { verificationOptOut } from "./completion-verification.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import type { RunControlKey } from "../run-control-keys.js";

export interface StreamTurnGateInput {
  toolCalls: ProviderToolCall[];
  content: string;
  reasoningContentForTurn: string | undefined;
  finishVisibleChatTurn: () => void;
}

export interface StreamTurnGateMutableState {
  toolCalls: ProviderToolCall[];
  content: string;
}

export interface StreamTurnGateHelpers {
  reasoningContentForTurn: string | undefined;
  finishVisibleChatTurn: () => void;
  setRecoveryControl: (
    key: RunControlKey,
    mode: RecoveryModeState,
    options?: { oneShot?: boolean; ttlTurns?: number }
  ) => void;
  /**
   * Arm a `stream_retry`. `answerAllowed`: the malformed thing was the turn's
   * shape (empty, repeated, echoed steering), not a tool call — a chat turn may
   * exit with a visible answer instead of being told to call a tool.
   */
  setStreamRetryText: (
    key: RunControlKey,
    summary: string,
    options?: { oneShot?: boolean; ttlTurns?: number; answerAllowed?: boolean }
  ) => void;
}

/**
 * A chat turn may complete straight from a stream gate (repetition cut,
 * thinking overflow, empty-response fallback) — but never around the
 * fail-closed deliverable-fidelity airlock. With an unresolved partial
 * deliverable it takes the ordinary finalize path, like code mode.
 */
export function chatShortcutMustFinalize(
  host: Pick<OrchestratorHost, "unresolvedPartialDeliverables">
): boolean {
  return host.unresolvedPartialDeliverables.size > 0;
}

/** How the client is told a streamed turn was thrown away. */
export type TurnDiscard =
  | { reason: DiscardReason | undefined; audit: TurnDiscardAudit; silent?: false }
  | { reason?: undefined; audit: TurnDiscardAudit; silent: true };

/**
 * The one exit for a stream turn that is thrown away and asked again: the
 * client retracts it, the loop guard counts it as a failed turn, and the
 * retry spends the recovery already granted. Arm any control before calling.
 */
export function retryDiscardedTurn(
  host: Pick<OrchestratorHost, "discardVisibleAssistantTurn" | "loopGuard">,
  recovery: RecoveryEvent,
  discard: TurnDiscard
): RetryTurn {
  host.discardVisibleAssistantTurn(discard.reason, discard.audit, discard.silent ?? false);
  host.loopGuard.recordTurn(false);
  return retryAfterRecovery(recovery);
}

/** What the blocked stop for an exhausted stream recovery reads and writes. */
export type StreamStopHost = Pick<
  OrchestratorHost,
  "emitTurnEndedToClient" | "history" | "id" | "traceRecorder" | "transitionTurn" | "turnState"
> &
  SubmitInputHost<"traceSubmitId">;

export function stopAfterExhaustedStreamRecovery(
  host: StreamStopHost,
  tctx: TurnContext,
  cause: StreamStopCause
): StreamTurnOutcome {
  const stopText = [
    HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED(cause),
    "",
    "The discarded response changed no files; changes made earlier in this run are kept. Try a smaller step, a different file, or another model."
  ].join("\n");
  host.history.addMessage({ role: "assistant", content: stopText });
  return completeTurn(host, tctx, {
    outcome: "blocked",
    content: stopText,
    reason: "stream_recovery_exhausted",
    verification: verificationOptOut("harness_stop")
  });
}

/**
 * A request that assemble could not give a useful reply (it compacted first).
 * Sent as sized it would come back as a one-token answer cut at the limit,
 * never as an overflow the reactive path could compact; the run fails as a
 * model whose window is too small (`contextFullError`).
 */
export function assertReplyRoom(
  host: OwnerCallbacksHost<"getServedContextTokens">,
  tctx: TurnContext
): void {
  if (!hasUsefulCompletionRoom(tctx.completionMaxTokens)) throw contextFullError(host, tctx);
}

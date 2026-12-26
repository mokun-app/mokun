import type { OrchestratorHost, TurnContext } from "./types.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import { messageContentText } from "../../../provider/openai-provider-types.js";
import { stripXmlToolCallMarkup } from "../../presentation/formatters/xml-tool-markup.js";
import { renderHarnessNote, type HarnessNote } from "../../../display-catalog/harness-stop.js";
import { completeTurn, type CompletedTurn } from "./complete-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";

/** The note a cancel that stopped running shell commands appends to the answer (rendered per UI language on the wire). */
export function buildAbortNote(
  host: SubmitCountersHost<"cancelledShellTaskCount">
): HarnessNote | undefined {
  const count = host.submitCounters.cancelledShellTaskCount;
  return count > 0 ? { code: "shell_tasks_cancelled", count } : undefined;
}

/**
 * A Stop while the model writes: the answer so far is on the user's screen, so
 * the next request has to carry it too. The live text is throttled, so the
 * client gets the same words once more as the turn's answer. The user may have
 * cut it to what they heard already (talk mode); then that cut is the answer.
 */
export function completeStoppedStream(
  host: Parameters<typeof completeAbortedTurn>[0] & Pick<OrchestratorHost, "history">,
  tctx: TurnContext
): CompletedTurn {
  const written = stripXmlToolCallMarkup(tctx.streamHandler.visibleParts().content).trim();
  if (!written) return completeAbortedTurn(host, tctx);
  host.history.dropTrailingNoThinkAnchor();
  const last = host.history.getHistory().at(-1);
  if (last?.role === "assistant") {
    return completeAbortedTurn(host, tctx, messageContentText(last.content), true);
  }
  host.history.addMessage({ role: "assistant", content: written });
  return completeAbortedTurn(host, tctx, written, true);
}

/**
 * The one abort completion every cancel path takes. A text-only answer whose
 * client commit was deferred (answer-commit plane) is committed here with the
 * cancel summary — otherwise the client never receives `turn_ended` for it.
 */
export function completeAbortedTurn(
  host: Pick<
    OrchestratorHost,
    "emitTurnEndedToClient" | "id" | "traceRecorder" | "transitionTurn" | "turnState"
  > &
    SubmitInputHost<"traceSubmitId"> &
    SubmitCountersHost<"cancelledShellTaskCount">,
  tctx: TurnContext,
  answer: string = tctx.loopCtx.output.lastSubstantialDeliverable,
  /** `answer` is what the stopped turn itself wrote, not an earlier turn's. */
  writtenByThisTurn = false
): CompletedTurn {
  const abortNote = buildAbortNote(host);
  if (abortNote) tctx.loopCtx.deliveryNotes.push(abortNote);
  const cancelSummary = abortNote ? renderHarnessNote(abortNote) : undefined;
  const awaiting = tctx.loopCtx.output.answerAwaitingClientCommit;
  if (awaiting) tctx.loopCtx.output.setAwaitingClientCommit(false);
  const draft = awaiting || writtenByThisTurn ? answer.trim() : "";
  const content = [draft, cancelSummary].filter((part): part is string => !!part).join("\n\n");
  return completeTurn(host, tctx, {
    outcome: "aborted",
    // The streamed draft is already counted in totalOutput; the summary is status.
    ...(awaiting || content
      ? { content, emitTurnEnded: true, appendToOutput: false }
      : { emitTurnEnded: false }),
    verification: verificationOptOut("aborted")
  });
}

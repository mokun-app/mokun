import type { OrchestratorHost, TurnContext } from "./types.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import { renderHarnessNote, type HarnessNote } from "../../harness-stop.js";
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
  deferredAnswer: string = tctx.loopCtx.output.lastSubstantialDeliverable
): CompletedTurn {
  const abortNote = buildAbortNote(host);
  if (abortNote) tctx.loopCtx.deliveryNotes.push(abortNote);
  const cancelSummary = abortNote ? renderHarnessNote(abortNote) : undefined;
  const awaiting = tctx.loopCtx.output.answerAwaitingClientCommit;
  if (awaiting) tctx.loopCtx.output.setAwaitingClientCommit(false);
  const draft = awaiting ? deferredAnswer.trim() : "";
  const content = [draft, cancelSummary].filter((part): part is string => !!part).join("\n\n");
  return completeTurn(host, tctx, {
    outcome: "aborted",
    // The streamed draft is already counted in totalOutput; the summary is status.
    ...(awaiting || cancelSummary
      ? { content, emitTurnEnded: true, appendToOutput: false }
      : { emitTurnEnded: false }),
    verification: verificationOptOut("aborted")
  });
}

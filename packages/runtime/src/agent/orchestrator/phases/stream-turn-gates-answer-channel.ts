import { harnessOwnedPromptText } from "../../prompts/system-prompts.js";
import {
  assessSteeringEcho,
  collectSteeringCorpus
} from "../../provenance/steering-echo-policy.js";
import { messageContentText } from "../../../provider/openai-provider-types.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";
import type { RunHandleHost } from "../host-run-state.js";
import { discardReason } from "../../turn/run/discard-reason.js";
import {
  retryDiscardedTurn,
  type StreamTurnGateHelpers,
  type StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { SubmitInputHost } from "../host-submit-input-state.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

type AnswerChannelHost = Pick<
  OrchestratorHost,
  | "activeRunControls"
  | "discardVisibleAssistantTurn"
  | "history"
  | "loopGuard"
  | "recordRecovery"
  | "systemPrompt"
  | "toolContextReminder"
  | "traceRecorder"
> &
  SubmitInputHost<"traceSubmitId"> &
  RunHandleHost<"controlCanary">;

function assessAnswerEcho(
  host: Pick<
    OrchestratorHost,
    "activeRunControls" | "history" | "systemPrompt" | "toolContextReminder"
  > &
    RunHandleHost<"controlCanary">,
  content: string
): ReturnType<typeof assessSteeringEcho> {
  // TOOL CONTEXT and the harness-written system prompt (mode / identity text)
  // are span-only corpus: counting them in the token-overlap ratio flags legitimate work
  // narration as echo (see AssessSteeringEchoOptions).
  const corpus = collectSteeringCorpus(
    [...host.activeRunControls.values()].map((entry) => messageContentText(entry.message.content))
  );
  // The user's own task vocabulary is not harness echo, even when a run
  // control quotes it (subject paths, expected output).
  const userPromptText = host.history
    .getHistory()
    .filter((message) => message.role === "user")
    .slice(-3)
    .map((m) => messageContentText(m.content))
    .join("\n");
  return assessSteeringEcho(content, corpus, {
    canary: host.run.controlCanary,
    spanOnlyCorpus: [host.toolContextReminder ?? "", harnessOwnedPromptText(host.systemPrompt)]
      .filter(Boolean)
      .join("\n"),
    ...(userPromptText.trim() ? { userPromptText } : {})
  });
}

/** Text-only echo turn: one budgeted retry, then the cleaned answer is delivered. */
function retryOrCleanEchoedAnswer(
  host: AnswerChannelHost,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers,
  cleaned: string
): StreamTurnOutcome | null {
  // Budgeted: an over-firing detector must not be able to storm — when the
  // budget is spent, deliver the cleaned answer instead of discarding again
  // (presentation sanitizer still strips control text downstream).
  const echoRecovery = spendRecovery(host, RECOVERY_BUDGETS.steeringEcho, {
    kind: "response_repair",
    subject: "assistant answer echoed harness steering",
    causeCode: "steering_echo",
    cause: "the visible answer was mostly harness control text",
    remedy: "retry once without the echo, then deliver the cleaned answer"
  });
  if (echoRecovery.allowed) {
    helpers.setStreamRetryText(
      "steering-echo",
      "Your last message mostly repeated harness control text. Do not quote or remanifest <system-reminder> / Recovery Mode / TOOL CONTEXT / control dumps. Continue with a tool call or a short user-facing answer.",
      { oneShot: true, answerAllowed: true }
    );
    return retryDiscardedTurn(host, echoRecovery, {
      reason: discardReason("discard.steering_echo"),
      audit: { code: "steering_echo", contentChars: state.content.length }
    });
  }
  if (cleaned.trim()) {
    state.content = cleaned;
  }
  return null;
}

export function handleAnswerChannelBackstop(
  host: AnswerChannelHost,
  tctx: TurnContext,
  state: StreamTurnGateMutableState,
  helpers: StreamTurnGateHelpers
): StreamTurnOutcome | null {
  if (!state.content.trim()) return null;
  const echo = assessAnswerEcho(host, state.content);
  if (tctx.modelProfile.answerChannelDiscipline === "strict" && echo.isMostlyEcho) {
    if (state.toolCalls.length === 0) {
      return retryOrCleanEchoedAnswer(host, state, helpers, echo.cleaned);
    }
    state.content = "";
  } else if (
    echo.cleaned !== state.content &&
    (echo.cleaned.trim() || state.toolCalls.length > 0)
  ) {
    // A text-only turn is never blanked here: the empty-turn handling runs
    // earlier (quality gate), so an emptied answer would reach the final gates
    // as a turn nothing owns. Keep it; the presentation sanitizer strips
    // control text downstream (same rule as the exhausted strict branch).
    state.content = echo.cleaned;
    for (const removal of echo.removals) {
      host.traceRecorder?.record({
        type: "answer_text_removed",
        submitId: host.submitInput.traceSubmitId,
        source: removal.source,
        chars: removal.chars
      });
    }
  }
  return null;
}

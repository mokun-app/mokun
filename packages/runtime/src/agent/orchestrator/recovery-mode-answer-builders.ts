/**
 * RecoveryMode builders whose exit is an ANSWER, not a tool call: a narrated
 * plan that needs its tool, a delivered answer whose claims are revised (to
 * the user — below the answer they see, or the whole answer when it was taken
 * back), and thinking that produced no visible answer. Split from
 * `recovery-mode-builders.ts` (size trigger).
 */

import type { RecoveryModeState } from "./recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";

/**
 * A caller's case ("Call `web_search` now, then answer with sources.") belongs
 * in the fields, never as prose appended after the rendered contract, which
 * would put a second imperative layer on top of an existing RecoveryMode.
 */
export function buildTextOnlyPlanRecoveryMode(
  summary: string,
  options?: {
    exitCondition?: string;
    allowedToolFamilies?: string[];
    suggestedTools?: string[];
    /** Appended to the shared "stop narrating" rule, never replacing it. */
    forbiddenPatterns?: string[];
    /**
     * A delivered answer whose CLAIMS lack evidence is revised, not replaced
     * by a tool call: its exit may be a corrected answer. Serving it the
     * narrated-plan imperative ("call the required tool now") would tell a
     * model with a finished, figure-labelled answer to call a tool it does not
     * need, and it would re-send an empty closing message instead of fixing the
     * figures.
     *
     * `shownToUser`: the answer streamed and stays visible (answer-commit
     * plane), so the revision appears below it. Told only what was wrong, the
     * model would answer the check ("I computed the values myself — they are
     * not quoted verbatim in the source documents") and repeat the whole answer
     * under the one the user had read. The revision is always written to the
     * user.
     */
    answerRevision?: { shownToUser: boolean };
  }
): RecoveryModeState {
  const revision = options?.answerRevision;
  return {
    kind: "text_only_plan",
    summary: revision
      ? `${summary} ${revision.shownToUser ? REVISION_BELOW_SHOWN_ANSWER : REVISION_REPLACES_ANSWER}`
      : summary,
    requiredNextAction: revision ? "answer_from_reasoning" : "execute_required_tool",
    exitCondition:
      options?.exitCondition ??
      "the next turn contains the required tool call instead of another narrated plan",
    forbiddenPatterns: [
      ...(revision
        ? [
            ...(revision.shownToUser ? ["repeating the answer the user already sees"] : []),
            "addressing this check or the system instead of the user"
          ]
        : ["repeating the same narrated next-step prose"]),
      ...(options?.forbiddenPatterns ?? [])
    ],
    ...(options?.allowedToolFamilies ? { allowedToolFamilies: options.allowedToolFamilies } : {}),
    ...(options?.suggestedTools ? { suggestedTools: options.suggestedTools } : {}),
    evidenceScope: revision
      ? RECOVERY_EVIDENCE_SCOPE.answerClaimsWithoutEvidence
      : RECOVERY_EVIDENCE_SCOPE.narratedPlanWithoutTool
  };
}

const REVISION_BELOW_SHOWN_ANSWER =
  "The user already sees that answer; what you write next appears directly below it, as a note to them.";
const REVISION_REPLACES_ANSWER =
  "That answer was not shown to the user; write the whole answer again, for them.";

/**
 * Chat mode finished its reasoning but emitted no visible answer. This is NOT
 * a `stream_retry`: nothing was malformed, so "retry with valid JSON" and
 * "avoid the same malformed output shape" describe a different incident and
 * contradict the summary the model is reading.
 */
export function buildChatContinuationRecoveryMode(): RecoveryModeState {
  return {
    kind: "chat_continuation",
    summary: "Your previous turn completed thinking but produced no visible answer.",
    requiredNextAction: "answer_from_reasoning",
    exitCondition:
      "the user's last message is answered in visible text, continuing the reasoning already done",
    forbiddenPatterns: ["restarting the analysis", "repeating the same thinking"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.thinkingWithoutAnswer
  };
}

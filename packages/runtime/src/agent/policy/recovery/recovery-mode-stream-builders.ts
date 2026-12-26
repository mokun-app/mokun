/**
 * RecoveryMode builders for a model response that did not come through: a
 * provider rejection, a dropped stream, a malformed, repeating or cut output.
 */

import type { RecoveryModeState } from "./recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";

export function buildProviderRetryRecoveryMode(summary: string): RecoveryModeState {
  return {
    kind: "provider_retry",
    summary,
    requiredNextAction: "resume_after_compaction",
    // Shared by causes that compacted nothing (template, image, inspection
    // rejections): the summary names the cause, the exit only the move.
    exitCondition: "the next turn resumes from current workspace state without broad re-reading",
    forbiddenPatterns: [
      "abandoning progress because of the previous provider rejection",
      "broad re-reading because of the previous provider rejection"
    ],
    allowedToolFamilies: ["targeted read", "active repair step"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.currentWorkspaceState
  };
}

/**
 * Mid-stream disconnect / stall after tokens were already delivered.
 * Distinct from `stream_retry` (malformed output) and compaction `provider_retry`.
 */
export function buildTransportRetryRecoveryMode(summary: string): RecoveryModeState {
  return {
    kind: "transport_retry",
    summary: summary.trim() || "The provider stream dropped mid-generation after partial output.",
    requiredNextAction: "resume_after_transport",
    exitCondition:
      "the next turn completes a fresh provider request without relying on the discarded partial stream",
    forbiddenPatterns: [
      "assuming the previous partial stream was written to the workspace",
      "re-emitting the same oversized single-shot write that may have caused the stall"
    ],
    allowedToolFamilies: ["incremental write", "targeted read", "active repair step"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.workspaceAfterDiscard
  };
}

export function buildStreamRetryRecoveryMode(
  summary: string,
  options?: { forbiddenPatterns?: string[]; answerAllowed?: boolean }
): RecoveryModeState {
  // A chat continuation is not a tool retry: when the turn's shape (not a tool
  // call) was malformed, a visible answer is an equally valid exit.
  if (options?.answerAllowed) {
    return {
      kind: "stream_retry",
      summary,
      requiredNextAction: "answer_from_reasoning",
      exitCondition: "the next turn is a visible answer or one valid tool call",
      forbiddenPatterns: options.forbiddenPatterns ?? ["repeating the same output"],
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.malformedStream
    };
  }
  return {
    kind: "stream_retry",
    summary,
    requiredNextAction: "retry_tool_with_valid_json",
    exitCondition: "the next retry emits one valid tool call",
    // The default names the usual cause; callers whose cause is different say
    // so rather than shipping a forbidden pattern that does not apply to them.
    forbiddenPatterns: options?.forbiddenPatterns ?? ["retrying the same malformed output shape"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.malformedStream
  };
}

/** The stream guard cut a response that restated itself: the retry takes a different step. */
export function buildRepetitionRetryRecoveryMode(options: {
  answerAllowed: boolean;
}): RecoveryModeState {
  return {
    kind: "stream_retry",
    summary: "Your last response repeated.",
    requiredNextAction: "switch_tool_or_strategy",
    exitCondition: options.answerAllowed
      ? "the next turn takes a different next step, a tool call or the final answer, instead of restating the repeated passage"
      : "the next turn takes a different next step, a tool call, instead of restating the repeated passage",
    forbiddenPatterns: ["restating the passage that repeated"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.repeatedOutput
  };
}

/** The output limit cut a text answer the user already sees: the retry writes only what follows it. */
export function buildCutAnswerRecoveryMode(options: {
  toolCallAllowed: boolean;
}): RecoveryModeState {
  return {
    kind: "stream_retry",
    summary:
      "Your last message was cut off at the output limit. The user already sees it as written.",
    requiredNextAction: "answer_from_reasoning",
    exitCondition: options.toolCallAllowed
      ? "the next turn continues the text from the point where it stopped, or makes the tool call it was leading up to"
      : "the next turn continues the text from the point where it stopped",
    forbiddenPatterns: [
      "repeating, restating or summarizing the text already written",
      "starting the answer over"
    ],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.cutAnswer
  };
}

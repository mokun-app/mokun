/**
 * request_user_input accepts either one decision or a short `questions` list.
 * The arguments are the model's declaration: only their structure is checked
 * (non-empty question, option and step counts), never the wording.
 */

import { missingTargetError } from "./tool-arg-targets.js";

// Stated in the request_user_input tool description ("max 6", "2–4 options") and in its refusal text.
// @provenance contract
export const USER_INPUT_MAX_STEPS = 6;
// @provenance contract
export const USER_INPUT_MAX_OPTIONS = 4;

export interface UserInputQuestionAssessment {
  ok: boolean;
  reason?: string;
}

export function assessUserInputQuestion(input: {
  question: string;
  optionCount: number;
}): UserInputQuestionAssessment {
  const question = input.question.trim();
  if (!question) {
    return { ok: false, reason: "question must be a non-empty string" };
  }

  if (input.optionCount > USER_INPUT_MAX_OPTIONS) {
    return {
      ok: false,
      reason: `Each decision supports at most ${USER_INPUT_MAX_OPTIONS} options. Narrow to the real choices or use freeform for that single question.`
    };
  }

  return { ok: true };
}

export function assessUserInputSteps(
  steps: Array<{ question: string; optionCount: number }>
): UserInputQuestionAssessment {
  if (steps.length === 0) {
    return { ok: false, reason: missingTargetError("request_user_input") };
  }
  if (steps.length > USER_INPUT_MAX_STEPS) {
    return {
      ok: false,
      reason: `request_user_input supports at most ${USER_INPUT_MAX_STEPS} sequential questions per call. Keep only the blocking decisions.`
    };
  }
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const gate = assessUserInputQuestion(step);
    if (!gate.ok) {
      return {
        ok: false,
        reason: `questions[${i}]: ${gate.reason ?? "invalid"}`
      };
    }
  }
  return { ok: true };
}

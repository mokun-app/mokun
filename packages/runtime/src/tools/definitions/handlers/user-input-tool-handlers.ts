import { randomUUID } from "node:crypto";
import type { UserInputStepPhrases } from "../../../contracts/presentation-types.js";
import {
  normalizeRequestUserInputArgs,
  type NormalizedUserInputFormField,
  type NormalizedUserInputTreeNode,
  type UserInputStepKind
} from "../../user-input-request.js";

export interface UserInputOption {
  id: string;
  label: string;
  description?: string;
}

export interface UserInputStep {
  id: string;
  /** Missing ≡ choice when options exist, else text (legacy callers). */
  kind?: UserInputStepKind;
  question: string;
  reason?: string;
  options: UserInputOption[];
  allowFreeform: boolean;
  multiSelect?: boolean;
  placeholder?: string;
  tree?: NormalizedUserInputTreeNode[];
  allowFiles?: boolean;
  allowDirectories?: boolean;
  formFields?: NormalizedUserInputFormField[];
  phrases?: UserInputStepPhrases;
}

/** One pause may carry multiple sequential steps (UI asks one after another). */
export interface UserInputRequest {
  id: string;
  steps: UserInputStep[];
}

export interface UserInputStepAnswer {
  stepId: string;
  answer: string;
  optionId?: string;
  optionIds?: string[];
  customText?: string;
}

export interface UserInputResolution {
  answers: UserInputStepAnswer[];
}

export interface UserInputToolDeps {
  requestUserInput?: (request: UserInputRequest) => Promise<UserInputResolution | null>;
}

/** Dispatch request_user_input. Returns null when `name` is not handled here. */
export async function handleUserInputTool(
  name: string,
  args: Record<string, unknown>,
  deps: UserInputToolDeps
): Promise<string | null> {
  if (name !== "request_user_input") return null;

  if (!deps.requestUserInput) {
    return JSON.stringify({
      success: false,
      error: "User input UI is not available in this runtime."
    });
  }
  const normalized = normalizeRequestUserInputArgs(args);
  if (!normalized.ok) {
    return JSON.stringify({
      success: false,
      error: normalized.reason
    });
  }
  const resolution = await deps.requestUserInput({
    id: randomUUID(),
    steps: normalized.steps
  });
  if (!resolution) {
    return JSON.stringify({
      success: false,
      cancelled: true,
      message:
        "The user input request was cancelled. Do not assume yes or no; choose the safest non-destructive path or stop and explain the blocker."
    });
  }
  const answers = resolution.answers.map((a) => {
    const options = normalized.steps.find((step) => step.id === a.stepId)?.options ?? [];
    const selected = (a.optionIds ?? []).map((id) => ({
      option_id: id,
      label: options.find((option) => option.id === id)?.label ?? id
    }));
    return {
      step_id: a.stepId,
      answer: a.answer,
      ...(a.optionId ? { option_id: a.optionId } : {}),
      ...(selected.length ? { selected_options: selected } : {}),
      ...(a.customText ? { custom_text: a.customText } : {})
    };
  });
  const first = resolution.answers[0];
  return JSON.stringify({
    success: true,
    answers,
    // Backward-compatible singular fields for single-step asks.
    ...(first
      ? {
          answer: first.answer,
          ...(first.optionId ? { option_id: first.optionId } : {})
        }
      : {})
  });
}

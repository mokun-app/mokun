/**
 * What the composer ask-user card sends for one step. Mirrors
 * `UserInputAnswerComposer` in MokunGUIKit (Mac + Companion): ticked options in
 * option order, typed text next to them, the readable `answer` composed the
 * same way. The runtime re-checks the ids and re-composes
 * (`tools/user-input-answer.ts`).
 */
import type { PendingUserInputOption } from "./interaction-store.js";

export interface UserInputSubmission {
  answer: string;
  /** Single choice. */
  optionId?: string;
  /** Multi-select choice, in option order. */
  optionIds?: string[];
  /** Text typed next to ticked options. */
  customText?: string;
}

/** A click on one option of a pick-one step answers at once. */
export function singleChoiceSubmission(option: PendingUserInputOption): UserInputSubmission {
  return { answer: option.label, optionId: option.id };
}

/** The ticked options plus the typed text; null while there is nothing to send. */
export function multiSelectSubmission(
  options: readonly PendingUserInputOption[],
  selectedIds: ReadonlySet<string>,
  text: string
): UserInputSubmission | null {
  const picked = options.filter((option) => selectedIds.has(option.id));
  const customText = text.trim();
  if (picked.length === 0) return customText ? { answer: customText } : null;
  const labels = picked.map((option) => option.label).join(", ");
  return {
    answer: customText ? `${labels}; ${customText}` : labels,
    optionIds: picked.map((option) => option.id),
    ...(customText ? { customText } : {})
  };
}

/** After an answer in a walked questionnaire: show the next step or send every answer (`then`). */
export type UserInputMove = "next" | "submit";

/** A step's earlier answer (`pendingUserInput.answered`), shown as chosen when the person comes back. */
export interface UserInputAnswered {
  answer: string;
  optionId?: string;
  optionIds?: string[];
  customText?: string;
}

/** The picked options and the typed text to put back into the step: an answer without picks was typed. */
export function restoredAnswer(answered: UserInputAnswered | undefined): {
  selected: Set<string>;
  text: string;
} {
  if (!answered) return { selected: new Set(), text: "" };
  const picked = answered.optionIds ?? (answered.optionId ? [answered.optionId] : []);
  return {
    selected: new Set(picked),
    text: picked.length === 0 ? answered.answer : (answered.customText ?? "")
  };
}

/**
 * What a walked step sends: the chosen option of a pick-one step, else the ticked options with the
 * text, else the typed text; null while nothing is chosen or typed.
 */
export function stepSubmission(
  options: readonly PendingUserInputOption[],
  selectedIds: ReadonlySet<string>,
  text: string,
  multi: boolean
): UserInputSubmission | null {
  if (multi) return multiSelectSubmission(options, selectedIds, text);
  const picked = options.find((option) => selectedIds.has(option.id));
  if (picked) return singleChoiceSubmission(picked);
  const typed = text.trim();
  return typed ? { answer: typed } : null;
}

/** The `resolveUserInput` params for a submission; `move` in a walked questionnaire. */
export function userInputParams(
  id: string,
  submission: UserInputSubmission,
  move?: UserInputMove
): Record<string, unknown> {
  return {
    id,
    ...(move ? { then: move } : {}),
    answer: submission.answer,
    ...(submission.optionId !== undefined ? { optionId: submission.optionId } : {}),
    ...(submission.optionIds ? { optionIds: submission.optionIds } : {}),
    ...(submission.customText ? { customText: submission.customText } : {})
  };
}

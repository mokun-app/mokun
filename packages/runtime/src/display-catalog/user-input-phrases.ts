/**
 * Question steps the runtime itself authors, built from catalog phrases
 *: each text field holds its phrase's base rendering, and the phrases
 * ride along on the step (`PendingUserInputStep.phrases`, runtime-only) so the
 * wire shows every client its UI language (`ipc/localized-state.ts`).
 */

import { renderBasePhrase } from "./render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type {
  UserInputOptionPhrases,
  UserInputStepPhrases
} from "../contracts/user-input-request.js";

/** A catalog phrase, or data (a server's message, a product name) shown as is. */
export type QuestionText = string | DisplayPhrase;

export interface PhrasedOption {
  id: string;
  label: QuestionText;
  description?: QuestionText;
}

export interface PhrasedQuestionFields {
  question: string;
  reason?: string;
  placeholder?: string;
  options: Array<{ id: string; label: string; description?: string }>;
  phrases?: UserInputStepPhrases;
}

function baseText(text: QuestionText): string {
  return typeof text === "string" ? text : renderBasePhrase(text);
}

function phraseOf(text: QuestionText | undefined): DisplayPhrase | undefined {
  return text === undefined || typeof text === "string" ? undefined : text;
}

/** A step's display fields in the base language, with the phrases behind them. */
export function phrasedQuestion(fields: {
  question: QuestionText;
  reason?: QuestionText;
  placeholder?: QuestionText;
  options?: PhrasedOption[];
}): PhrasedQuestionFields {
  const options: Record<string, UserInputOptionPhrases> = {};
  for (const option of fields.options ?? []) {
    const label = phraseOf(option.label);
    const description = phraseOf(option.description);
    if (label || description) {
      options[option.id] = { ...(label ? { label } : {}), ...(description ? { description } : {}) };
    }
  }
  const question = phraseOf(fields.question);
  const reason = phraseOf(fields.reason);
  const placeholder = phraseOf(fields.placeholder);
  const phrases: UserInputStepPhrases = {
    ...(question ? { question } : {}),
    ...(reason ? { reason } : {}),
    ...(placeholder ? { placeholder } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {})
  };
  return {
    question: baseText(fields.question),
    ...(fields.reason !== undefined ? { reason: baseText(fields.reason) } : {}),
    ...(fields.placeholder !== undefined ? { placeholder: baseText(fields.placeholder) } : {}),
    options: (fields.options ?? []).map((option) => ({
      id: option.id,
      label: baseText(option.label),
      ...(option.description !== undefined ? { description: baseText(option.description) } : {})
    })),
    ...(Object.keys(phrases).length > 0 ? { phrases } : {})
  };
}

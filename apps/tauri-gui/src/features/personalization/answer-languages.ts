/**
 * Languages Settings offers for a fixed answer language, named by the
 * platform in the UI language (`Intl.DisplayNames`) — no per-language label
 * tables. A tag another client stored stays selectable.
 */

import { ANSWER_LANGUAGE_AUTO } from "../../domain/personalization.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

const OFFERED_TAGS = [
  "en",
  "de",
  "es",
  "fr",
  "it",
  "pt",
  "nl",
  "pl",
  "tr",
  "ru",
  "ja",
  "ko",
  "zh-Hans"
] as const;

export interface AnswerLanguageOption {
  value: string;
  label: string;
}

function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([activeUiLocale], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

export function answerLanguageOptions(current: string): AnswerLanguageOption[] {
  const tags: string[] = [...OFFERED_TAGS];
  if (current !== ANSWER_LANGUAGE_AUTO && !tags.includes(current)) tags.push(current);
  return [
    { value: ANSWER_LANGUAGE_AUTO, label: uiText("personalization.language.auto") },
    ...tags.map((tag) => ({ value: tag, label: languageName(tag) }))
  ];
}

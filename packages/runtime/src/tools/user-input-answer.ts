import { truncate } from "../utils/text-utils.js";

/** What a client sends for one step (`resolveUserInput` params). */
export interface RawUserInputStepAnswer {
  answer?: unknown;
  optionId?: unknown;
  optionIds?: unknown;
  customText?: unknown;
}

export interface ResolvedUserInputStepAnswer {
  answer: string;
  optionId?: string;
  optionIds?: string[];
  customText?: string;
}

/** Typed text next to ticked options is bounded like any model-bound free text. @provenance cap */
const USER_INPUT_MAX_CUSTOM_TEXT = 4_000;

/** What the model reads at the end of a typed answer that exceeded the bound. */
function boundCustomText(text: string): string {
  if (text.length <= USER_INPUT_MAX_CUSTOM_TEXT) return text;
  const kept = truncate(text, USER_INPUT_MAX_CUSTOM_TEXT, "");
  return `${kept}\n[the user's answer continued; ${text.length - kept.length} more characters were cut]`;
}

/**
 * The answer the model sees for a choice step. Ticked option ids are checked
 * against the step's own options (unknown ids drop, order follows the options,
 * a single-select step keeps one), and the readable `answer` is composed here
 * from those options' labels plus the typed text — a client's composition is
 * only the fallback when no id survives.
 */
export function resolveUserInputStepAnswer(
  step: { options: ReadonlyArray<{ id: string; label: string }>; multiSelect?: boolean },
  raw: RawUserInputStepAnswer
): { ok: true; value: ResolvedUserInputStepAnswer } | { ok: false; reason: string } {
  const clientAnswer = typeof raw.answer === "string" ? raw.answer : "";
  const rawIds = Array.isArray(raw.optionIds)
    ? raw.optionIds.filter((id): id is string => typeof id === "string")
    : typeof raw.optionId === "string" && raw.optionId
      ? [raw.optionId]
      : [];
  const picked = step.options.filter((option) => rawIds.includes(option.id));
  const chosen = step.multiSelect ? picked : picked.slice(0, 1);
  const customText =
    typeof raw.customText === "string" ? boundCustomText(raw.customText.trim()) : "";

  if (chosen.length === 0) {
    if (step.multiSelect && !clientAnswer.trim() && !customText) {
      return { ok: false, reason: "select at least one option or type an answer" };
    }
    return { ok: true, value: { answer: clientAnswer || customText } };
  }
  if (!step.multiSelect) {
    return {
      ok: true,
      value: { answer: clientAnswer || chosen[0]!.label, optionId: chosen[0]!.id }
    };
  }
  const labels = chosen.map((option) => option.label).join(", ");
  return {
    ok: true,
    value: {
      answer: customText ? `${labels}; ${customText}` : labels,
      optionIds: chosen.map((option) => option.id),
      ...(customText ? { customText } : {})
    }
  };
}

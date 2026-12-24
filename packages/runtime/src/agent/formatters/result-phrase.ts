/**
 * Builders for the catalog phrases of a tool result's body. A formatter returns
 * Mokun's own words as keys and the tool's data as args, so the body renders
 * in the base language for storage and in each client's language on the wire
 * (`presentation/display-catalog/step-phrases.ts`).
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { joinedPhrase, phrase, textPhrase } from "../presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import {
  formatToolResultChrome,
  type ToolResultChromeKind
} from "../../tools/tool-result/tool-result-outcome.js";

/** The parts joined by a layout phrase (`ask.layout.*`, `result.layout.*`); an empty list is empty text. */
export function joinPhrases(layout: StepProseKey, parts: readonly DisplayPhrase[]): DisplayPhrase {
  if (parts.length === 0) return textPhrase("");
  return joinedPhrase(layout, parts as [DisplayPhrase, ...DisplayPhrase[]]);
}

export function linesOf(parts: readonly DisplayPhrase[]): DisplayPhrase {
  return joinPhrases("ask.layout.lines", parts);
}

/** `withToolResultChrome` as a phrase: the outcome lead in the reader's language, then the body. */
export function chromePhrase(
  kind: ToolResultChromeKind,
  body: DisplayPhrase | string
): DisplayPhrase {
  const text = typeof body === "string" ? body.trim() : body;
  if (text === "") return textPhrase(formatToolResultChrome(kind));
  return phrase(`result.chrome.${kind}`, { body: text });
}

/** The phrase's rendering cut to `max` characters in every language. */
export function cappedPhrase(source: DisplayPhrase, max: number): DisplayPhrase {
  return { ...source, truncate: max };
}

/** A failure line from a tool's `error` field, or the catalog default when it names none. */
export function failurePhrase(error: unknown, fallback: StepProseKey): DisplayPhrase {
  return chromePhrase(
    "failure",
    error === undefined || error === null ? phrase(fallback) : asScalarString(error)
  );
}

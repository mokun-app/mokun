import { phrase, renderBasePhrase } from "../../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";

/**
 * Why a visible discard happened. `text` is the base-language sentence (log,
 * event); `copy` is the catalog phrase each client shows in its UI language.
 * A discard that is not silent takes this type, so its wording cannot ship as
 * a bare English string.
 */
export interface DiscardReason {
  text: string;
  copy: DisplayPhrase;
}

/** The reason for a `discard.*` catalog key; its base text is rendered from the same phrase. */
export function discardReason(
  key: Extract<StepProseKey, `discard.${string}`>,
  args?: Record<string, string>
): DiscardReason {
  const copy = phrase(key, args);
  return { text: renderBasePhrase(copy), copy };
}

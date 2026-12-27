/**
 * A previewed step: a dry run answered the call without running it
 * (`reportSimulatedResult`). The step is settled as done under its own title,
 * and that title key is how every summary tells it from work that happened.
 */

import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";
import type { StepPhrases, TurnStepSnapshot } from "../../contracts/presentation-types.js";

export const PREVIEW_TITLE_KEY: StepTitleKey = "previewed";

/** Whether a step or a tool message's presentation is a preview. */
export function isPreview(item: { phrases?: StepPhrases | undefined } | undefined): boolean {
  return item?.phrases?.title?.key === PREVIEW_TITLE_KEY;
}

/**
 * The fields a running step took from its arguments that name a file or an
 * action as real: a preview keeps none, so no client lists or cards it.
 */
export function withoutRunningClaims(step: TurnStepSnapshot): TurnStepSnapshot {
  const { targetPath: _targetPath, browser: _browser, outline: _outline, ...rest } = step;
  return rest;
}

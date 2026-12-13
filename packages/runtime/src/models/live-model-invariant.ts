/**
 * The live model is always a model chats can run: while any model is checked,
 * the live provider and model are one of the checked, unpaused ones. Pure.
 */

import type { ProviderModelRef } from "./model-availability.js";
import type { ModelChoice } from "./model-choices.js";

function sameRef(a: ProviderModelRef, b: ProviderModelRef): boolean {
  return a.provider === b.provider && a.model === b.model;
}

/** The first unpaused choice, in picker order, other than `removed`; null when none is left. */
export function modelChoiceSuccessor(
  choices: readonly ModelChoice[],
  removed: ProviderModelRef
): ModelChoice | null {
  return choices.find((choice) => !choice.paused && !sameRef(choice, removed)) ?? null;
}

/**
 * The pick the live provider and model must move to, or null when they may
 * stay: nothing is checked, the live pick is a pickable choice, or no
 * unpaused choice exists to move to.
 */
export function liveModelCorrection(args: {
  checkedCount: number;
  live: ProviderModelRef;
  choices: readonly ModelChoice[];
}): ProviderModelRef | null {
  if (args.checkedCount === 0) return null;
  if (args.choices.some((choice) => !choice.paused && sameRef(choice, args.live))) return null;
  const next = args.choices.find((choice) => !choice.paused);
  return next ? { provider: next.provider, model: next.model } : null;
}

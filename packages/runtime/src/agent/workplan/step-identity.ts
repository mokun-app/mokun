/**
 * Workplan step-identity plane: models invent step names from titles/nudges
 * ("modularize") when prompts hide canonical ids. Resolve-or-reject once here
 * so every synonym class gets the same treatment — not one-off aliases.
 */

import { foldForMatch, isUnspacedScriptWord, segmentWords } from "../../utils/text-segmentation.js";
import type { WorkplanEpoch, WorkplanStep } from "./types.js";

export interface WorkplanStepRef {
  id: string;
  title: string;
}

export type ResolveStepIdResult =
  | { ok: true; stepId: string; resolvedFrom?: string }
  | {
      ok: false;
      error: string;
      valid_step_ids: string[];
      active_step_id?: string;
      did_you_mean?: string;
    };

/** Case/accent/punctuation-insensitive form of a step token, in any script: modular-core ≡ ModularCore. */
export function normalizeStepToken(value: string): string {
  return stepWords(value).join("");
}

/** Folded words of a step id or title; `_` joins ICU words, but in an id it separates them. */
function stepWords(value: string): string[] {
  return segmentWords(foldForMatch(value).replace(/_/g, " "));
}

/** Length of the shorter word when it begins the longer one and is long enough to mean something, else 0. */
function sharedWordPrefix(a: string, b: string): number {
  const [short, long] = [...a].length <= [...b].length ? [a, b] : [b, a];
  const shortLength = [...short].length;
  if (!long.startsWith(short)) return 0;
  return shortLength >= (isUnspacedScriptWord(short) ? 2 : 4) ? shortLength : 0;
}

function bestWordPrefix(request: readonly string[], target: readonly string[]): number {
  let best = 0;
  for (const r of request) for (const t of target) best = Math.max(best, sharedWordPrefix(r, t));
  return best;
}

function scoreCandidate(requested: string, step: WorkplanStepRef): number {
  const req = normalizeStepToken(requested);
  if (!req) return 0;
  const id = normalizeStepToken(step.id);
  if (req === id) return 100;
  const requestWords = stepWords(requested);
  const idShared = bestWordPrefix(requestWords, stepWords(step.id));
  if (idShared > 0) return 70 + Math.min(20, idShared);
  if (bestWordPrefix(requestWords, stepWords(step.title)) > 0) return 55;
  return 0;
}

/**
 * Resolve a model-supplied step_id against the epoch's real step ids/titles.
 * Unique high-confidence match wins; otherwise return structured rejection.
 */
export function resolveWorkplanStepId(
  requested: string,
  steps: WorkplanStepRef[],
  options?: { activeStepId?: string }
): ResolveStepIdResult {
  const trimmed = requested.trim();
  const valid = steps.map((s) => s.id);
  if (!trimmed) {
    return {
      ok: false,
      error: "step_id is required for start/complete/cancel.",
      valid_step_ids: valid,
      ...(options?.activeStepId ? { active_step_id: options.activeStepId } : {})
    };
  }

  const exact = steps.find((s) => s.id === trimmed);
  if (exact) return { ok: true, stepId: exact.id };

  const scored = steps
    .map((step) => ({ step, score: scoreCandidate(trimmed, step) }))
    .filter((row) => row.score >= 55)
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];
  if (best && (!second || best.score > second.score)) {
    return {
      ok: true,
      stepId: best.step.id,
      ...(best.step.id !== trimmed ? { resolvedFrom: trimmed } : {})
    };
  }

  const didYouMean = best?.step.id;
  return {
    ok: false,
    error: `Unknown step_id "${trimmed}". Use an id from valid_step_ids (not a title synonym).`,
    valid_step_ids: valid,
    ...(options?.activeStepId ? { active_step_id: options.activeStepId } : {}),
    ...(didYouMean ? { did_you_mean: didYouMean } : {})
  };
}

/** The one step a request-opened epoch starts with, before the model authors its own. */
export const REQUEST_PLACEHOLDER_STEP_ID = "implementation";

export function requestPlaceholderStep(): WorkplanStep {
  return { id: REQUEST_PLACEHOLDER_STEP_ID, title: "Implement requested work", requirements: [] };
}

/** The placeholder as seeded: nobody started, scoped or required anything on it. */
export function isRequestPlaceholder(step: WorkplanStep): boolean {
  return (
    step.id === REQUEST_PLACEHOLDER_STEP_ID &&
    step.status === undefined &&
    step.requirements.length === 0 &&
    !Array.isArray(step.allowedPatterns)
  );
}

/** Steps the model authored replace the placeholder; it never sits beside them. */
export function withoutRequestPlaceholder<T extends Pick<WorkplanEpoch, "steps">>(epoch: T): T {
  return epoch.steps.some(isRequestPlaceholder)
    ? { ...epoch, steps: epoch.steps.filter((step) => !isRequestPlaceholder(step)) }
    : epoch;
}

/** First `step-N` no step uses yet, so generated ids start at 1 and stay unique. */
export function nextStepId(steps: readonly WorkplanStepRef[]): string {
  const used = new Set(steps.map((step) => step.id));
  let n = 1;
  while (used.has(`step-${n}`)) n += 1;
  return `step-${n}`;
}

/**
 * The step the plan is on: the slice plane's pointer when it has one, else the
 * step the model started and has not finished. Plain steps carry only a
 * status, so the pointer alone would report none while a step is running.
 */
export function activeStepIdOf(epoch: {
  activeStepId?: string;
  steps: readonly Pick<WorkplanStep, "id" | "status">[];
}): string | undefined {
  return epoch.activeStepId ?? epoch.steps.find((step) => step.status === "active")?.id;
}

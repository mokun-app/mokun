/**
 * How long the steps behind a rail row took (Swift `RailStepDuration`): the wall
 * time between a step's start and end stamps, from the moment its row appeared.
 */

import type { ChatStepView } from "../../domain/presentation.js";

/**
 * A settled row shows its time from here on — the threshold thinking uses for
 * its own (`ThinkingDurationFormat.minDisplayedMs`).
 * @provenance contract
 */
const MIN_DISPLAYED_MS = 500;
/**
 * A running row shows its clock from here on; a step that settles sooner never flashes one.
 * @provenance design
 */
export const MIN_RUNNING_SECONDS = 3;

function inFlight(step: ChatStepView): boolean {
  return step.phase === "running" || step.phase === "pending";
}

/** What a settled step took: a thought's own thinking time, else its stamps; null when neither is known. */
function stepMs(step: ChatStepView): number | null {
  if (step.kind === "thinking" && step.thinkingDurationMs !== undefined) {
    return Math.max(0, step.thinkingDurationMs);
  }
  if (step.startedAt === undefined || step.completedAt === undefined) return null;
  return Math.max(0, step.completedAt - step.startedAt);
}

/** Whole seconds the settled steps took together; null while one runs, a stamp is missing, or the total is too short to show. */
export function settledStepSeconds(steps: readonly ChatStepView[]): number | null {
  let totalMs = 0;
  for (const step of steps) {
    const ms = inFlight(step) ? null : stepMs(step);
    if (ms === null) return null;
    totalMs += ms;
  }
  return totalMs >= MIN_DISPLAYED_MS ? Math.max(1, Math.round(totalMs / 1000)) : null;
}

/** When the first step still in flight started (ms since epoch); null when none runs or it has no stamp. */
export function runningStepSince(steps: readonly ChatStepView[]): number | null {
  return steps.find(inFlight)?.startedAt ?? null;
}

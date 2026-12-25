/**
 * Thinking duration — the single owner of "how long did this turn think?".
 *
 * A turn interleaves several thinking steps (thought → tool → thought → …).
 * Three call sites need a duration — the runtime turn summary, the Swift
 * collapse header, and the per-step Swift rail row — each with a different
 * scope (whole turn / completed-only / one step). Derived independently, the
 * rail would flip between the completed sum and a new thought's own elapsed
 * time while it is in flight.
 *
 * The rule this module encodes: a thinking duration is ALWAYS the total across
 * every thinking step in scope, in-flight ones included, and it never decreases
 * while a turn runs. `TurnThinkingDuration.swift` mirrors it for the GUI; keep
 * the two in sync rather than adding a third derivation.
 */

import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase, TurnStepSnapshot } from "../../contracts/presentation-types.js";

/** Durations below this read as noise — callers suppress the chip entirely. */
export const MIN_DISPLAYED_THINKING_MS = 500; // @provenance design

/**
 * Elapsed time of a single thinking step. Finished steps use the stamped
 * duration; in-flight steps count up from `startedAt` so the total stays
 * monotone instead of jumping when the step finally completes.
 */
export function stepThinkingMs(step: TurnStepSnapshot, now = Date.now()): number {
  if (step.kind !== "thinking") return 0;
  // In-flight: count up from startedAt. A stamped duration on a running step is
  // stale by construction, and preferring it makes the total tick backwards the
  // moment the step completes. Treat completedAt as authoritative past-tense.
  if ((step.phase === "running" || step.phase === "pending") && step.completedAt === undefined) {
    return step.startedAt !== undefined ? Math.max(0, now - step.startedAt) : 0;
  }
  if (step.thinkingDurationMs !== undefined) return Math.max(0, step.thinkingDurationMs);
  if (step.completedAt !== undefined && step.startedAt !== undefined) {
    return Math.max(0, step.completedAt - step.startedAt);
  }
  return 0;
}

/** Total thinking time across a step list — in-flight thoughts included. */
export function totalThinkingMs(steps: readonly TurnStepSnapshot[], now = Date.now()): number {
  let total = 0;
  for (const step of steps) total += stepThinkingMs(step, now);
  return total;
}

/**
 * True when any thinking step in scope is still in flight.
 * A step that already carries `completedAt` is past-tense even if phase were
 * wrongly reopened — tense must stay monotone so the rail cannot flicker
 * Thought ↔ Thinking (see LiveTurnTracker.upsertThinking).
 */
export function hasRunningThinking(steps: readonly TurnStepSnapshot[]): boolean {
  return steps.some(
    (step) =>
      step.kind === "thinking" &&
      (step.phase === "running" || step.phase === "pending") &&
      step.completedAt === undefined
  );
}

/** "Thought for 12s" / "Thinking for 1m 5s" as a display-catalog phrase. */
function durationPhrase(ms: number, past: boolean): DisplayPhrase {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) {
    return phrase(past ? "collapse.thought_for" : "collapse.thinking_for", { seconds });
  }
  return phrase(past ? "collapse.thought_for_minutes" : "collapse.thinking_for_minutes", {
    minutes: Math.floor(seconds / 60),
    seconds: seconds % 60
  });
}

export function formatThoughtDuration(ms: number): string {
  return renderBasePhrase(durationPhrase(ms, true));
}

/**
 * One label for a thinking scope. While anything is in flight stay in present
 * tense (`Thinking…` / `Thinking for Ns`) — flipping to `Thought for` mid-flight
 * is what made the rail flicker as the second counter ticked up.
 */
export function thinkingDurationPhrase(
  steps: readonly TurnStepSnapshot[],
  now = Date.now()
): DisplayPhrase | undefined {
  const hasAny = steps.some((step) => step.kind === "thinking");
  if (!hasAny) return undefined;
  const ms = totalThinkingMs(steps, now);
  if (hasRunningThinking(steps)) {
    if (ms >= MIN_DISPLAYED_THINKING_MS) return durationPhrase(ms, false);
    return phrase("collapse.thinking");
  }
  if (ms >= MIN_DISPLAYED_THINKING_MS) return durationPhrase(ms, true);
  return phrase("collapse.thought_briefly");
}

/** Group times below this read as noise — the header keeps its thinking chip. @provenance design */
const MIN_WORKED_MS = 1000;

/**
 * "Worked 1m 52s": the wall time of a settled step list, from its first start to its last
 * completion. Absent while a step runs, when the steps carry no clock, or for a blink.
 */
export function workedDurationPhrase(
  steps: readonly TurnStepSnapshot[]
): DisplayPhrase | undefined {
  if (steps.some((step) => step.phase === "running" || step.phase === "pending")) return undefined;
  const starts = steps.flatMap((step) => (step.startedAt !== undefined ? [step.startedAt] : []));
  const ends = steps.flatMap((step) => (step.completedAt !== undefined ? [step.completedAt] : []));
  if (starts.length === 0 || ends.length === 0) return undefined;
  const ms = Math.max(...ends) - Math.min(...starts);
  if (ms < MIN_WORKED_MS) return undefined;
  const seconds = Math.round(ms / 1000);
  const duration =
    seconds < 60
      ? phrase("collapse.duration_seconds", { seconds })
      : phrase("collapse.duration_minutes", {
          minutes: Math.floor(seconds / 60),
          seconds: seconds % 60
        });
  return phrase("collapse.worked", { duration });
}

/** The base-language text of `thinkingDurationPhrase`. */
export function thinkingDurationLabel(
  steps: readonly TurnStepSnapshot[],
  now = Date.now()
): string | undefined {
  const label = thinkingDurationPhrase(steps, now);
  return label && renderBasePhrase(label);
}

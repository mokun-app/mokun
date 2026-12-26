/** The transitions of one thinking step on the live rail. */

import type { buildThinkingPresentation } from "./build-thinking-presentation.js";
import { phrasesOf } from "./live-step-fields.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

type ThinkingPresentation = ReturnType<typeof buildThinkingPresentation>;

/** A running thought taking more reasoning: its settle fields are dropped. */
export function reopenedThinkingStep(
  current: TurnStepSnapshot,
  reasoning: string,
  presentation: ThinkingPresentation
): TurnStepSnapshot {
  const { completedAt: _completedAt, thinkingDurationMs: _thinkingDurationMs, ...base } = current;
  return {
    ...base,
    reasoning,
    title: presentation.title,
    summary: presentation.summary,
    ...phrasesOf(presentation),
    phase: "running"
  };
}

export function openedThinkingStep(
  id: string,
  reasoning: string,
  presentation: ThinkingPresentation
): TurnStepSnapshot {
  return {
    id,
    kind: "thinking",
    phase: "running",
    title: presentation.title,
    summary: presentation.summary,
    ...phrasesOf(presentation),
    icon: presentation.icon,
    reasoning,
    startedAt: Date.now()
  };
}

/** The finished thought: `body` replaces its reasoning when the episode has its own text. */
export function sealedThinkingStep(
  current: TurnStepSnapshot,
  body: string | undefined
): TurnStepSnapshot {
  const completedAt = current.completedAt ?? Date.now();
  const thinkingDurationMs =
    current.thinkingDurationMs ??
    (current.startedAt !== undefined ? Math.max(0, completedAt - current.startedAt) : undefined);
  return {
    ...current,
    phase: "completed",
    completedAt,
    ...(body ? { reasoning: body } : {}),
    ...(thinkingDurationMs !== undefined ? { thinkingDurationMs } : {})
  };
}

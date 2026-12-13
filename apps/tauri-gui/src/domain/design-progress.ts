/**
 * What Mokun does right now in an open design (C5): the live turn's
 * current step as the runtime labels it (`AgentState.liveTurnPresentation` —
 * the running step's live `activity`, else its title). No client wording of
 * progress (T5): when the runtime says nothing, the line is empty.
 */

import { readTurnStep } from "./presentation.js";

export function designWorkingLine(
  liveTurn: { steps: ReadonlyArray<unknown> } | null | undefined
): string | null {
  const steps = (liveTurn?.steps ?? []).flatMap((value) => {
    const step = readTurnStep(value);
    return step ? [step] : [];
  });
  const current =
    [...steps].reverse().find((step) => step.phase === "running") ?? steps.at(-1) ?? null;
  if (!current) return null;
  const line = (current.activity ?? current.title).trim();
  return line || null;
}

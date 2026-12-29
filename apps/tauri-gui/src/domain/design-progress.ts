/**
 * What Mokun does right now in an open design (C5): the live turn's
 * current step as the runtime labels it (`AgentState.liveTurnPresentation` —
 * the running step's live `activity`, else its title). No client wording of
 * progress (T5): when the runtime says nothing, the line is empty.
 */

import type { LiveTurnPresentation } from "@mokun/runtime/ipc/browser";
import { isRecord } from "./is-record.js";
import { readTurnStep } from "./presentation.js";

export type DesignStage = NonNullable<LiveTurnPresentation["designStage"]>;

/** The design step the runtime says the live turn is in; null when it says none. */
export function readDesignStage(liveTurn: { designStage?: unknown } | null): DesignStage | null {
  const value = liveTurn?.designStage;
  if (!isRecord(value) || typeof value.change !== "boolean") return null;
  return value.stage === "prepare" || value.stage === "write" || value.stage === "check"
    ? (value as unknown as DesignStage)
    : null;
}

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

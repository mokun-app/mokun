/**
 * Live-turn step deltas for the state-patch plane.
 *
 * Replacing `liveTurnPresentation` wholesale on every tool/thinking tick would
 * re-ship dozens of unchanged steps at ~20 Hz on long rails. Same mechanism as `messagesDelta`: id-stable upserts, full replace only when
 * the turn identity changes or the diff is unsafe.
 */
import type { LiveTurnPresentation, TurnStepSnapshot } from "../contracts/presentation-types.js";

export const MAX_LIVE_TURN_STEP_UPSERTS = 96; // @provenance cap

export interface LiveTurnDelta {
  turnId: string;
  upsertSteps: TurnStepSnapshot[];
  removeStepIds?: string[];
  collapseSummary?: string | null;
  groups?: LiveTurnPresentation["groups"] | null;
  filesChanged?: LiveTurnPresentation["filesChanged"] | null;
  startedAt?: number;
}

export type LiveTurnDiffResult =
  | { kind: "clear" }
  | { kind: "full"; presentation: LiveTurnPresentation }
  | { kind: "delta"; delta: LiveTurnDelta }
  | { kind: "none" };

function sameIdOrder(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function diffLiveTurnPresentation(
  previous: LiveTurnPresentation | null | undefined,
  next: LiveTurnPresentation | null | undefined
): LiveTurnDiffResult {
  if (previous === next) return { kind: "none" };
  if (!next) return { kind: "clear" };
  if (!previous || previous.turnId !== next.turnId) {
    return { kind: "full", presentation: next };
  }

  const prevById = new Map(previous.steps.map((step) => [step.id, step]));
  const nextIds = new Set(next.steps.map((step) => step.id));

  const removeStepIds = previous.steps
    .filter((step) => !nextIds.has(step.id))
    .map((step) => step.id);

  const upsertSteps: TurnStepSnapshot[] = [];
  for (const step of next.steps) {
    const prior = prevById.get(step.id);
    if (prior === undefined || prior !== step) upsertSteps.push(step);
  }

  if (upsertSteps.length > MAX_LIVE_TURN_STEP_UPSERTS) {
    return { kind: "full", presentation: next };
  }

  const prevSurviving = previous.steps
    .filter((step) => nextIds.has(step.id))
    .map((step) => step.id);
  const nextSurviving = next.steps.filter((step) => prevById.has(step.id)).map((step) => step.id);
  if (!sameIdOrder(prevSurviving, nextSurviving)) {
    return { kind: "full", presentation: next };
  }
  // A delta appends new steps; one inserted above a surviving step (the answer
  // above the tools its model call streamed) needs the full order.
  const lastSurviving = next.steps.findLastIndex((step) => prevById.has(step.id));
  if (next.steps.some((step, index) => !prevById.has(step.id) && index < lastSurviving)) {
    return { kind: "full", presentation: next };
  }

  const summaryChanged = previous.collapseSummary !== next.collapseSummary;
  const groupsChanged = previous.groups !== next.groups;
  const filesChanged = previous.filesChanged !== next.filesChanged;
  const startedChanged = previous.startedAt !== next.startedAt;

  if (
    upsertSteps.length === 0 &&
    removeStepIds.length === 0 &&
    !summaryChanged &&
    !groupsChanged &&
    !filesChanged &&
    !startedChanged
  ) {
    return { kind: "none" };
  }

  return {
    kind: "delta",
    delta: {
      turnId: next.turnId,
      upsertSteps,
      ...(removeStepIds.length > 0 ? { removeStepIds } : {}),
      ...(summaryChanged ? { collapseSummary: next.collapseSummary ?? null } : {}),
      ...(groupsChanged ? { groups: next.groups ?? null } : {}),
      ...(filesChanged ? { filesChanged: next.filesChanged ?? null } : {}),
      ...(startedChanged ? { startedAt: next.startedAt } : {})
    }
  };
}

export function applyLiveTurnDelta(
  current: LiveTurnPresentation | null | undefined,
  delta: LiveTurnDelta
): LiveTurnPresentation {
  const base: LiveTurnPresentation =
    current && current.turnId === delta.turnId
      ? current
      : {
          turnId: delta.turnId,
          steps: [],
          startedAt: delta.startedAt ?? Date.now(),
          ...(delta.collapseSummary ? { collapseSummary: delta.collapseSummary } : {}),
          ...(delta.groups ? { groups: delta.groups } : {}),
          ...(delta.filesChanged ? { filesChanged: delta.filesChanged } : {})
        };

  let steps = base.steps;
  if (delta.removeStepIds && delta.removeStepIds.length > 0) {
    const remove = new Set(delta.removeStepIds);
    steps = steps.filter((step) => !remove.has(step.id));
  }
  if (delta.upsertSteps.length > 0) {
    steps = [...steps];
    for (const step of delta.upsertSteps) {
      const index = steps.findIndex((row) => row.id === step.id);
      if (index >= 0) steps[index] = step;
      else steps.push(step);
    }
  }

  const collapseSummary =
    delta.collapseSummary === undefined
      ? base.collapseSummary
      : delta.collapseSummary === null
        ? undefined
        : delta.collapseSummary;
  const groups =
    delta.groups === undefined ? base.groups : delta.groups === null ? undefined : delta.groups;
  const filesChanged =
    delta.filesChanged === undefined
      ? base.filesChanged
      : delta.filesChanged === null
        ? undefined
        : delta.filesChanged;

  // exactOptionalPropertyTypes: omit optional keys instead of assigning `undefined`.
  return {
    turnId: base.turnId,
    steps,
    startedAt: delta.startedAt ?? base.startedAt,
    ...(collapseSummary !== undefined ? { collapseSummary } : {}),
    ...(groups !== undefined ? { groups } : {}),
    ...(filesChanged !== undefined ? { filesChanged } : {}),
    ...(base.bodiesDeferred !== undefined ? { bodiesDeferred: base.bodiesDeferred } : {})
  };
}

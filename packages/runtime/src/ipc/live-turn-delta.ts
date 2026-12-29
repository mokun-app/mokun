/**
 * Live-turn step deltas for the state-patch plane.
 *
 * Replacing `liveTurnPresentation` wholesale on every tool/thinking tick would
 * re-ship dozens of unchanged steps at ~20 Hz on long rails. Same mechanism as `messagesDelta`: id-stable upserts, full replace only when
 * the turn identity changes or the diff is unsafe.
 */
import type { LiveTurnPresentation, TurnStepSnapshot } from "../contracts/presentation-types.js";

export const MAX_LIVE_TURN_STEP_UPSERTS = 96; // @provenance cap

/** Presentation fields a delta carries when they change; `steps` travels as upserts. */
type FieldKey = Exclude<keyof LiveTurnPresentation, "turnId" | "steps" | "startedAt">;

/** A field absent from a delta is unchanged; `null` clears it. */
export type LiveTurnDelta = {
  turnId: string;
  upsertSteps: TurnStepSnapshot[];
  removeStepIds?: string[];
  startedAt?: number;
} & { [K in FieldKey]?: NonNullable<LiveTurnPresentation[K]> | null };

/** Compares lists every snapshot rebuilds, so identity would report each as changed. */
function sameContent(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** One entry per field: a new presentation field does not compile until it travels. */
const SAME_FIELD: Record<FieldKey, (a: unknown, b: unknown) => boolean> = {
  collapseSummary: Object.is,
  collapsePhrases: sameContent,
  groups: Object.is,
  filesChanged: Object.is,
  deliverableFiles: sameContent,
  designStage: Object.is,
  bodiesDeferred: Object.is
};

const FIELD_KEYS = Object.keys(SAME_FIELD) as FieldKey[];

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

  const fields = changedFields(previous, next);
  const startedChanged = previous.startedAt !== next.startedAt;

  if (
    upsertSteps.length === 0 &&
    removeStepIds.length === 0 &&
    Object.keys(fields).length === 0 &&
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
      ...fields,
      ...(startedChanged ? { startedAt: next.startedAt } : {})
    }
  };
}

function changedFields(
  previous: LiveTurnPresentation,
  next: LiveTurnPresentation
): Partial<LiveTurnDelta> {
  const changed: Partial<Record<FieldKey, unknown>> = {};
  for (const key of FIELD_KEYS) {
    if (!SAME_FIELD[key](previous[key], next[key])) changed[key] = next[key] ?? null;
  }
  return changed as Partial<LiveTurnDelta>;
}

function mergedSteps(steps: TurnStepSnapshot[], delta: LiveTurnDelta): TurnStepSnapshot[] {
  let next = steps;
  if (delta.removeStepIds && delta.removeStepIds.length > 0) {
    const remove = new Set(delta.removeStepIds);
    next = next.filter((step) => !remove.has(step.id));
  }
  if (delta.upsertSteps.length === 0) return next;
  next = [...next];
  for (const step of delta.upsertSteps) {
    const index = next.findIndex((row) => row.id === step.id);
    if (index >= 0) next[index] = step;
    else next.push(step);
  }
  return next;
}

/**
 * The inverse of {@link diffLiveTurnPresentation}. A delta for a turn that is
 * not held starts an empty rail; one without a start time then takes the clock.
 */
export function applyLiveTurnDelta(
  current: LiveTurnPresentation | null | undefined,
  delta: LiveTurnDelta
): LiveTurnPresentation {
  const base = current && current.turnId === delta.turnId ? current : null;
  const next: LiveTurnPresentation = {
    ...base,
    turnId: delta.turnId,
    steps: mergedSteps(base?.steps ?? [], delta),
    startedAt: delta.startedAt ?? base?.startedAt ?? Date.now()
  };
  const fields = next as unknown as Record<FieldKey, unknown>;
  for (const key of FIELD_KEYS) {
    const value = delta[key];
    if (value === null) delete fields[key];
    else if (value !== undefined) fields[key] = value;
  }
  return next;
}

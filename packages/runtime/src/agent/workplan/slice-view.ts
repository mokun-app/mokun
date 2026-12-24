import type { SlicePlanState, WorkSlice } from "../slice-orchestrator.js";
import type { WorkplanEpoch, WorkplanStep } from "./types.js";

/** A step carries slice scope when it has allowedPatterns (possibly empty after sanitize). */
export function stepHasSliceFields(step: WorkplanStep): boolean {
  return Array.isArray(step.allowedPatterns);
}

export function workSliceFromStep(step: WorkplanStep): WorkSlice {
  return {
    id: step.id,
    title: step.title,
    allowedPatterns: step.allowedPatterns ?? ["*"],
    acceptanceChecks: step.acceptanceChecks ?? step.notes ?? [],
    ...(step.requiredHarnessChecks ? { requiredHarnessChecks: step.requiredHarnessChecks } : {})
  };
}

function requirementsForSlice(slice: WorkSlice, prior?: WorkplanStep) {
  if (prior?.requirements?.length) return prior.requirements;
  return (slice.requiredHarnessChecks ?? []).map((check) => ({
    id: `slice:${slice.id}:${check}`,
    subject: [] as string[],
    checkRefs: [check],
    origin: "harness" as const
  }));
}

export function stepFromWorkSlice(slice: WorkSlice, prior?: WorkplanStep): WorkplanStep {
  return {
    id: slice.id,
    title: slice.title,
    requirements: requirementsForSlice(slice, prior),
    ...(prior?.notes?.length ? { notes: prior.notes } : {}),
    ...(prior?.status ? { status: prior.status } : {}),
    ...(prior?.unverified ? { unverified: prior.unverified } : {}),
    allowedPatterns: [...slice.allowedPatterns],
    acceptanceChecks: [...slice.acceptanceChecks],
    ...(slice.requiredHarnessChecks
      ? { requiredHarnessChecks: [...slice.requiredHarnessChecks] }
      : {})
  };
}

/**
 * Derive the runtime SlicePlanState view from an epoch.
 * Returns null when no step carries slice fields (plain plan-only epoch).
 */
export function sliceStateFromEpoch(epoch: WorkplanEpoch): SlicePlanState | null {
  const sliceSteps = epoch.steps.filter(stepHasSliceFields);
  if (sliceSteps.length === 0) return null;
  const slices = sliceSteps.map(workSliceFromStep);
  let activeIndex = 0;
  if (epoch.activeStepId) {
    const idx = slices.findIndex((slice) => slice.id === epoch.activeStepId);
    if (idx >= 0) activeIndex = idx;
  }
  return { slices, activeIndex };
}

/**
 * Write a SlicePlanState back onto the epoch (transition helper).
 * Non-slice steps are preserved in place; slice steps are replaced in order
 * at their existing positions, with new slices appended after the last slice step.
 */
export function epochWithSliceState(epoch: WorkplanEpoch, state: SlicePlanState): WorkplanEpoch {
  const byId = new Map(epoch.steps.map((step) => [step.id, step]));
  const sliceIds = new Set(state.slices.map((slice) => slice.id));

  // Rebuild: keep relative order of non-slice steps; replace/insert slice steps
  // where the first slice-carrying step was (or append if none existed).
  const firstSliceIdx = epoch.steps.findIndex(stepHasSliceFields);
  const insertAt = firstSliceIdx >= 0 ? firstSliceIdx : epoch.steps.length;
  const before = epoch.steps
    .slice(0, insertAt)
    .filter((step) => !stepHasSliceFields(step) && !sliceIds.has(step.id));
  const after = epoch.steps
    .slice(insertAt)
    .filter((step) => !stepHasSliceFields(step) && !sliceIds.has(step.id));

  const sliceSteps = state.slices.map((slice) => {
    const prior = byId.get(slice.id);
    return stepFromWorkSlice(slice, prior);
  });
  const active = state.slices[state.activeIndex];
  const next: WorkplanEpoch = {
    ...epoch,
    steps: [...before, ...sliceSteps, ...after],
    updatedAt: new Date().toISOString()
  };
  if (active?.id) next.activeStepId = active.id;
  else delete next.activeStepId;
  return next;
}

import { randomUUID } from "node:crypto";
import { sliceStateFromEpoch } from "./slice-view.js";
import { emptyWorkplan, loadWorkplan, saveWorkplan, upsertWorkplanEpoch } from "./store.js";
import { requestPlaceholderStep } from "./step-identity.js";
import type { Workplan, WorkplanEpoch, WorkplanScope } from "./types.js";
import { truncate } from "../../utils/text-utils.js";

/** The request as an epoch goal: one line, within the goal budget. */
function requestGoal(userMessage: string): string {
  return truncate(userMessage.replace(/\s+/g, " ").trim(), 2_000, "");
}

function openEpoch(goal: string): WorkplanEpoch {
  const now = new Date().toISOString();
  return {
    id: `epoch-${randomUUID().slice(0, 8)}`,
    goal,
    openedAt: now,
    updatedAt: now,
    status: "active",
    steps: [requestPlaceholderStep()],
    layout: [],
    conventions: [],
    migratedFrom: ["request"]
  };
}

/**
 * Open work the model authored: a step it planned (explicit pending / active
 * status), one carrying requirements, or a slice at or after the active one —
 * none of them done. The request placeholder step (no status, no
 * requirements, no slice scope) is not work anyone committed to.
 */
function hasOpenAuthoredSteps(epoch: WorkplanEpoch): boolean {
  const slices = sliceStateFromEpoch(epoch);
  const remainingSliceIds = new Set(
    slices?.slices.slice(slices.activeIndex).map((slice) => slice.id) ?? []
  );
  return epoch.steps.some(
    (step) =>
      step.status !== "done" &&
      step.status !== "cancelled" &&
      (step.status === "pending" ||
        step.status === "active" ||
        step.requirements.length > 0 ||
        remainingSliceIds.has(step.id))
  );
}

/** The stored plan of this conversation, or a new one with an epoch opened from the request. */
async function loadOrOpenWorkplan(scope: WorkplanScope, userMessage: string): Promise<Workplan> {
  const existing = await loadWorkplan(scope);
  if (existing) return existing;
  const workplan = upsertWorkplanEpoch(emptyWorkplan(), openEpoch(requestGoal(userMessage)));
  await saveWorkplan(scope, workplan);
  return workplan;
}

/**
 * Structural, never read from wording: an epoch with open authored steps stays
 * active on every submit ("weiter", "続けて", "continúa" alike) until the model
 * completes, cancels or replaces those steps; without open work, a distinct
 * request supersedes the epoch.
 */
export async function ensureWorkplanForSubmit(
  scope: WorkplanScope,
  userMessage: string
): Promise<Workplan> {
  const workplan = await loadOrOpenWorkplan(scope, userMessage);
  const active = workplan.activeEpochId
    ? workplan.epochs.find((epoch) => epoch.id === workplan.activeEpochId)
    : null;
  if (active && hasOpenAuthoredSteps(active)) return workplan;

  // The first load already opened an epoch from this exact request.
  if (
    active &&
    active.migratedFrom?.includes("request") &&
    active.goal === requestGoal(userMessage)
  ) {
    return workplan;
  }
  const now = new Date().toISOString();
  const prior = active ? { ...active, status: "superseded" as const, updatedAt: now } : null;
  const next = openEpoch(requestGoal(userMessage));
  const epochs = workplan.epochs.map((epoch) => (prior && epoch.id === prior.id ? prior : epoch));
  epochs.push(next);
  const updated: Workplan = { ...workplan, activeEpochId: next.id, epochs };
  await saveWorkplan(scope, updated);
  return updated;
}

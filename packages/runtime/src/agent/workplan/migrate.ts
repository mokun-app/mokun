import { randomUUID } from "node:crypto";
import { rename } from "node:fs/promises";
import path from "node:path";
import { loadAcceptanceContract } from "../acceptance-contract.js";
import { projectWorkplanStores } from "./projection.js";
import { sliceStateFromEpoch } from "./slice-view.js";
import { emptyWorkplan, loadWorkplan, saveWorkplan, upsertWorkplanEpoch } from "./store.js";
import { requestPlaceholderStep } from "./step-identity.js";
import type { Workplan, WorkplanEpoch, WorkplanScope, WorkplanStep } from "./types.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** The request as an epoch goal: one line, within the goal budget. */
function requestGoal(userMessage: string): string {
  return truncate(userMessage.replace(/\s+/g, " ").trim(), 2_000, "");
}

const LEGACY_STORE_FILES = [
  "slice-plan.json",
  "implementation-plan.json",
  "implementation-plan.md",
  "spec-summary.json",
  "spec-summary.md"
] as const;

function epochFromLegacy(input: {
  goal: string;
  steps: WorkplanStep[];
  layout: WorkplanEpoch["layout"];
  conventions: string[];
  migratedFrom: string[];
  activeStepId?: string;
  specSources?: string[];
}): WorkplanEpoch {
  const now = new Date().toISOString();
  return {
    id: `epoch-${randomUUID().slice(0, 8)}`,
    goal: input.goal,
    openedAt: now,
    updatedAt: now,
    status: "active",
    steps: input.steps,
    layout: input.layout,
    conventions: input.conventions,
    migratedFrom: input.migratedFrom,
    ...(input.activeStepId ? { activeStepId: input.activeStepId } : {}),
    ...(input.specSources?.length ? { specSources: input.specSources } : {})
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

function epochFromRequest(userMessage: string): WorkplanEpoch {
  // Request-opened epochs start with empty machine requirements. Keyword-derived
  // acceptance criteria are prompt obligations only; blocking checkRefs come from
  // authored slices / workplan tool steps (and done-gate sniff applicability).
  return epochFromLegacy({
    goal: requestGoal(userMessage),
    steps: [requestPlaceholderStep()],
    layout: [],
    conventions: [],
    migratedFrom: ["request"]
  });
}

/** Rename legacy plan files after a successful absorption into workplan.json. */
export async function retireLegacyPlanFiles(workspaceRoot: string): Promise<string[]> {
  const ts = Date.now();
  const retired: string[] = [];
  for (const name of LEGACY_STORE_FILES) {
    const from = path.join(workspaceRoot, ".mokun", name);
    const to = path.join(workspaceRoot, ".mokun", `${name}.migrated-${ts}`);
    try {
      await rename(from, to);
      retired.push(name);
    } catch (error) {
      // absent
      noteSuppressedError("migrate.retireLegacyPlanFiles", error, "probe");
    }
  }
  if (retired.length > 0) {
    console.info(`[workplan] retired legacy plan files after migration: ${retired.join(", ")}`);
  }
  return retired;
}

/**
 * Read-only adapters absorb old authored stores on first use.
 *
 * Acceptance-contract criteria are NOT projected into workplan checkRefs —
 * keyword-derived "blocking" evidence haunted unrelated tasks. Machine gates
 * stay on authored slice requirements + change-shape sniff.
 */
export async function migrateLegacyWorkplan(
  scope: WorkplanScope,
  userMessage: string
): Promise<Workplan> {
  const existing = await loadWorkplan(scope);
  if (existing) return existing;
  const { workspaceRoot } = scope;
  const proj = await projectWorkplanStores(workspaceRoot);
  const contract = loadAcceptanceContract(workspaceRoot);
  const steps: WorkplanStep[] = [...proj.steps];
  const goal = proj.goal ?? contract?.request ?? requestGoal(userMessage);
  const epoch =
    steps.length > 0
      ? epochFromLegacy({
          goal,
          steps,
          layout: proj.layout,
          conventions: proj.conventions,
          migratedFrom: proj.migratedFrom,
          ...(proj.activeStepId ? { activeStepId: proj.activeStepId } : {}),
          ...(proj.specSources ? { specSources: proj.specSources } : {})
        })
      : epochFromLegacy({
          goal,
          steps: [requestPlaceholderStep()],
          layout: [],
          conventions: [],
          migratedFrom: ["request"]
        });
  const workplan = upsertWorkplanEpoch(emptyWorkplan(), epoch);
  await saveWorkplan(scope, workplan);
  if (
    proj.migratedFrom.some(
      (src) => src === "slice-plan" || src === "implementation-plan" || src === "spec-summary"
    )
  ) {
    await retireLegacyPlanFiles(workspaceRoot);
  }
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
  const workplan = await migrateLegacyWorkplan(scope, userMessage);
  const active = workplan.activeEpochId
    ? workplan.epochs.find((epoch) => epoch.id === workplan.activeEpochId)
    : null;
  if (active && hasOpenAuthoredSteps(active)) return workplan;

  // The first migration already opened an epoch from this exact request.
  if (
    active &&
    active.migratedFrom?.includes("request") &&
    active.goal === requestGoal(userMessage)
  ) {
    return workplan;
  }
  const now = new Date().toISOString();
  const prior = active ? { ...active, status: "superseded" as const, updatedAt: now } : null;
  const next = epochFromRequest(userMessage);
  const epochs = workplan.epochs.map((epoch) => (prior && epoch.id === prior.id ? prior : epoch));
  epochs.push(next);
  const updated: Workplan = { ...workplan, activeEpochId: next.id, epochs };
  await saveWorkplan(scope, updated);
  return updated;
}

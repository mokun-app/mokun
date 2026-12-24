import { readSpecGoal } from "./spec-distill.js";
import { REQUEST_PLACEHOLDER_STEP_ID } from "./step-identity.js";
import type { WorkplanEpoch, WorkplanStep } from "./types.js";
import type { WorkspaceOccupancy } from "../task-harness/task-harness-types.js";

const GENERIC_DEFAULT_STEPS: WorkplanStep[] = [
  {
    id: "scaffold",
    title: "Project scaffold and dependencies",
    requirements: [],
    status: "pending",
    notes: ["foundation"]
  },
  {
    id: "implement",
    title: "Core implementation",
    requirements: [],
    status: "pending",
    notes: ["build"]
  },
  {
    id: "verify",
    title: "all checks pass",
    requirements: [],
    status: "pending",
    notes: ["verify"]
  }
];

export function shouldEnableImplementationPlanSteps(options: {
  pendingTodoCount: number;
  hasPlanSteps: boolean;
  occupancy?: WorkspaceOccupancy;
  greenfield?: boolean;
}): boolean {
  if (options.hasPlanSteps) return true;
  // Existing trees: do not seed scaffold/verify steps from polish/implement verbs.
  if (options.occupancy === "existing" && !options.greenfield) return false;
  if (options.occupancy === "empty") return false;
  // The request's wording never seeds steps (no verb table in any language).
  return options.pendingTodoCount >= 4;
}

/** Seed plain (non-slice) plan steps onto an epoch when none exist yet. */
export function seedImplementationSteps(
  epoch: WorkplanEpoch,
  _options: {
    userMessage: string;
    stackId?: string;
    servingClass?: import("../task-harness/task-harness-types.js").ServingClass;
  }
): WorkplanEpoch {
  const hasPlanSteps = epoch.steps.some((step) => !Array.isArray(step.allowedPatterns));
  if (
    hasPlanSteps &&
    epoch.steps.some(
      (s) =>
        s.id !== REQUEST_PLACEHOLDER_STEP_ID &&
        s.id !== "acceptance" &&
        !s.id.startsWith("acceptance:")
    )
  ) {
    return epoch;
  }
  const steps = GENERIC_DEFAULT_STEPS.map((s) => ({ ...s }));
  const preserved = epoch.steps.filter(
    (step) =>
      step.id === "acceptance" ||
      step.id.startsWith("acceptance:") ||
      Array.isArray(step.allowedPatterns)
  );
  return {
    ...epoch,
    steps: [...steps, ...preserved],
    updatedAt: new Date().toISOString()
  };
}

/**
 * Spec paths into epoch.specSources (no legacy file write). The goal stays the
 * request's or the model's; a spec title only fills a goal that is still blank.
 */
export async function applySpecSummaryToEpoch(
  workspaceRoot: string,
  epoch: WorkplanEpoch,
  sourcePaths: string[]
): Promise<WorkplanEpoch> {
  if (sourcePaths.length === 0) return epoch;
  const goal = epoch.goal.trim() ? undefined : await readSpecGoal(workspaceRoot, sourcePaths);
  return {
    ...epoch,
    goal: goal ?? epoch.goal,
    specSources: [...sourcePaths],
    updatedAt: new Date().toISOString()
  };
}

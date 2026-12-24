import type { WorkplanEpoch } from "./types.js";
import { sliceStateFromEpoch, stepHasSliceFields } from "./slice-view.js";
import { isInventedBrownfieldDefaultPlan } from "../slice-orchestrator.js";
import type { ProjectedStepStatus } from "./progress-projection.js";

/** A step's position in the plan — the one status read by the prompt and the compaction bridge. */
export interface WorkplanStepProgress {
  id: string;
  title: string;
  status: ProjectedStepStatus | undefined;
  /** Left behind while the project's tests could not run. */
  unverified?: true;
}

const SLICE_MARKERS: Record<ProjectedStepStatus, string> = {
  active: "→ ACTIVE",
  done: "✓ done",
  cancelled: "cancelled",
  pending: "pending"
};

function sliceStatus(index: number, activeIndex: number): ProjectedStepStatus {
  if (index === activeIndex) return "active";
  return index < activeIndex ? "done" : "pending";
}

function isUnverified(epoch: WorkplanEpoch, stepId: string): boolean {
  return epoch.steps.some((step) => step.id === stepId && step.unverified === true);
}

function planSteps(epoch: WorkplanEpoch) {
  return epoch.steps.filter((step) => !stepHasSliceFields(step)).slice(0, 12);
}

/** Slice view the prompt shows; the invented brownfield default stays hidden. */
function visibleSliceState(epoch: WorkplanEpoch) {
  const sliceState = sliceStateFromEpoch(epoch);
  return sliceState && !isInventedBrownfieldDefaultPlan(sliceState.slices) ? sliceState : null;
}

/**
 * Typed status of every step the prompt lists: slices by their place relative
 * to the active slice, plan steps by projection over the authored status.
 */
export function workplanStepProgress(
  epoch: WorkplanEpoch,
  projectedStatuses?: Map<string, ProjectedStepStatus>
): WorkplanStepProgress[] {
  const sliceState = visibleSliceState(epoch);
  const slices = (sliceState?.slices ?? []).map((slice, i) => ({
    id: slice.id,
    title: slice.title,
    status: sliceStatus(i, sliceState!.activeIndex),
    ...(isUnverified(epoch, slice.id) ? { unverified: true as const } : {})
  }));
  const steps = planSteps(epoch).map((step) => ({
    id: step.id,
    title: step.title,
    status: projectedStatuses?.get(step.id) ?? step.status
  }));
  return [...slices, ...steps];
}

/**
 * One bounded prompt projection covering the slice plan,
 * implementation plan and spec summary.
 * Evidence owns verify progress; optional projection surfaces foundation/structure
 * movement from disk without inventing verify evidence.
 */
export function formatWorkplanPrompt(
  epoch: WorkplanEpoch,
  options?: { projectedStatuses?: Map<string, ProjectedStepStatus> }
): string {
  const lines = ["[WORKPLAN — HOST NORMALIZED]", `Goal: ${epoch.goal}`];
  if (epoch.specSources?.length) {
    lines.push(`Spec sources: ${epoch.specSources.slice(0, 6).join(", ")}`);
  }

  const sliceState = sliceStateFromEpoch(epoch);
  if (sliceState && visibleSliceState(epoch)) {
    lines.push("", "Active slice scope:");
    for (let i = 0; i < sliceState.slices.length; i++) {
      const slice = sliceState.slices[i]!;
      const marker = SLICE_MARKERS[sliceStatus(i, sliceState.activeIndex)];
      const unverified = isUnverified(epoch, slice.id) ? ", not verified" : "";
      lines.push(`${i + 1}. **${slice.title}** \`id=${slice.id}\` (${marker}${unverified})`);
      if (slice.allowedPatterns[0] !== "*") {
        lines.push(`   Allowed paths: ${slice.allowedPatterns.join(", ")}`);
      } else {
        lines.push("   Allowed paths: entire workspace (`*`)");
      }
      if (slice.acceptanceChecks.length > 0) {
        lines.push(`   Done when: ${slice.acceptanceChecks.join("; ")}`);
      }
    }
    const active = sliceState.slices[sliceState.activeIndex];
    if (active) {
      lines.push(
        `Active slice: **${active.title}**. Continue that work; Mokun updates the plan from todos and evidence.`
      );
    }
    lines.push(
      "If a blocker appears mid-run, call `workplan` with action `insert_slice` or `replan` — do not improvise outside the plan."
    );
  }

  const listedPlanSteps = planSteps(epoch);
  if (listedPlanSteps.length > 0) {
    lines.push("", "Steps:");
    for (const step of listedPlanSteps) {
      const checks = step.requirements.flatMap((requirement) => requirement.checkRefs);
      const projected = options?.projectedStatuses?.get(step.id);
      const statusLabel = projected ?? step.status;
      const status = statusLabel ? ` [${statusLabel}]` : "";
      const projectedNote =
        projected && projected !== step.status
          ? " (projected from disk — Mokun updates the plan from todos and evidence)"
          : "";
      lines.push(
        `- \`${step.id}\` ${step.title}${status}${projectedNote}${checks.length ? ` (evidence: ${[...new Set(checks)].join(", ")})` : ""}`
      );
    }
  } else if (!sliceState) {
    lines.push("", "Steps:");
    for (const step of epoch.steps.slice(0, 12)) {
      const checks = step.requirements.flatMap((requirement) => requirement.checkRefs);
      lines.push(
        `- \`${step.id}\` ${step.title}${checks.length ? ` (evidence: ${[...new Set(checks)].join(", ")})` : ""}`
      );
    }
  }

  if (epoch.layout.length > 0) {
    lines.push("", "Intended layout:");
    for (const item of epoch.layout.slice(0, 16)) {
      lines.push(`- ${item.path}${item.role ? ` — ${item.role}` : ""}`);
    }
  }
  if (epoch.conventions.length > 0) {
    lines.push("", "Conventions:", ...epoch.conventions.slice(0, 8).map((item) => `- ${item}`));
  }
  lines.push(
    "Verify progress is derived from fresh evidence; foundation/structure labels may reflect files already on disk."
  );
  return lines.join("\n");
}

/**
 * The step actions of the `workplan` tool: add, start, complete, cancel.
 */

import { advanceSlice, canAdvanceSlice, setActiveSliceIndex } from "./slice-orchestrator.js";
import { epochWithSliceState, sliceStateFromEpoch, stepHasSliceFields } from "./slice-view.js";
import {
  activeStepIdOf,
  nextStepId,
  resolveWorkplanStepId,
  withoutRequestPlaceholder
} from "./step-identity.js";
import type { WorkplanToolArgs } from "./tool.js";
import type { WorkplanEpoch, WorkplanStep } from "./types.js";

export const STEP_STATUS_MAP: Record<string, WorkplanStep["status"]> = {
  add_step: "pending",
  start_step: "active",
  complete_step: "done",
  cancel_step: "cancelled"
};

export type StepActionResult =
  | { ok: true; epoch: WorkplanEpoch; response: Record<string, unknown> }
  | {
      ok: false;
      error: string;
      valid_step_ids?: string[];
      active_step_id?: string;
      did_you_mean?: string;
    };

function applyAddStep(epoch: WorkplanEpoch, args: WorkplanToolArgs): StepActionResult {
  const base = withoutRequestPlaceholder(epoch);
  const toAdd = parseStepsArg(args, base.steps);
  if (toAdd.length === 0) {
    return { ok: false, error: "Provide steps[] or title + optional step_id." };
  }
  const steps = [...base.steps];
  for (const step of toAdd) {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = { ...steps[idx]!, ...step, requirements: steps[idx]!.requirements };
    else steps.push(step);
  }
  return {
    ok: true,
    epoch: { ...base, steps },
    response: { ok: true, action: "add", added: toAdd.map((s) => s.id) }
  };
}

/**
 * Slice-backed steps: start/complete also move activeStepId so bookkeeping
 * stays aligned with evidence auto-advance (one identity plane). A `done`
 * result is the finished answer (evidence already advanced past the slice).
 */
function moveSliceCursor(
  epoch: WorkplanEpoch,
  action: string,
  stepId: string
): { epoch: WorkplanEpoch } | { done: StepActionResult } {
  const sliceState = sliceStateFromEpoch(epoch);
  const idx = sliceState ? sliceState.slices.findIndex((slice) => slice.id === stepId) : -1;
  if (!sliceState || idx < 0) return { epoch };
  if (action === "start_step") {
    return { epoch: epochWithSliceState(epoch, setActiveSliceIndex(sliceState, idx)) };
  }
  if (action !== "complete_step") return { epoch };
  if (idx < sliceState.activeIndex) {
    // Evidence already advanced past this slice — idempotent success.
    return {
      done: {
        ok: true,
        epoch,
        response: withSliceNextState(
          {
            ok: true,
            action: "complete",
            step_id: stepId,
            status: "completed",
            already_advanced: true,
            active_step_id: activeStepIdOf(epoch) ?? null,
            message:
              `Step "${stepId}" was already behind the active slice` +
              (epoch.activeStepId ? ` (${epoch.activeStepId})` : "") +
              ". No further complete_step needed — keep writing."
          },
          epoch
        )
      }
    };
  }
  if (idx === sliceState.activeIndex && canAdvanceSlice(sliceState)) {
    return { epoch: epochWithSliceState(epoch, advanceSlice(sliceState)) };
  }
  // Last slice: keep active, just mark done.
  if (idx === sliceState.activeIndex) {
    return { epoch: { ...epoch, ...(stepId ? { activeStepId: stepId } : {}) } };
  }
  return { epoch };
}

export function applyStepAction(
  epoch: WorkplanEpoch,
  action: string,
  args: WorkplanToolArgs
): StepActionResult {
  if (action === "add_step") return applyAddStep(epoch, args);

  const rawStepId = typeof args.step_id === "string" ? args.step_id : "";
  const currentStepId = activeStepIdOf(epoch);
  const resolved = resolveWorkplanStepId(rawStepId, epoch.steps, {
    ...(currentStepId ? { activeStepId: currentStepId } : {})
  });
  if (!resolved.ok) {
    return {
      ok: false,
      error: resolved.error,
      valid_step_ids: resolved.valid_step_ids,
      ...(resolved.active_step_id ? { active_step_id: resolved.active_step_id } : {}),
      ...(resolved.did_you_mean ? { did_you_mean: resolved.did_you_mean } : {})
    };
  }
  const stepId = resolved.stepId;
  const status = STEP_STATUS_MAP[action];
  if (!status) {
    return { ok: false, error: `Unknown action "${action}".` };
  }

  const target = epoch.steps.find((step) => step.id === stepId)!;
  let nextEpoch: WorkplanEpoch = {
    ...epoch,
    steps: epoch.steps.map((step) => (step.id === stepId ? { ...step, status } : step))
  };
  if (stepHasSliceFields(target)) {
    const moved = moveSliceCursor(nextEpoch, action, stepId);
    if ("done" in moved) return moved.done;
    nextEpoch = moved.epoch;
  }

  const legacyStatus =
    action === "start_step"
      ? "in_progress"
      : action === "complete_step"
        ? "completed"
        : "cancelled";
  return {
    ok: true,
    epoch: nextEpoch,
    response: withSliceNextState(
      {
        ok: true,
        action: action.replace(/_step$/, ""),
        step_id: stepId,
        status: legacyStatus,
        active_step_id: activeStepIdOf(nextEpoch) ?? null,
        ...(resolved.resolvedFrom
          ? {
              resolved_from: resolved.resolvedFrom,
              message: `Resolved "${resolved.resolvedFrom}" → "${stepId}".`
            }
          : {})
      },
      nextEpoch
    )
  };
}

/** Attach derived slice plan so loop post-effects share one identity plane. */
function withSliceNextState(
  response: Record<string, unknown>,
  epoch: WorkplanEpoch
): Record<string, unknown> {
  const next_state = sliceStateFromEpoch(epoch);
  if (!next_state) return response;
  return { ...response, next_state };
}

function parseStepsArg(args: WorkplanToolArgs, existing: readonly WorkplanStep[]): WorkplanStep[] {
  const fromArray: WorkplanStep[] = [];
  if (Array.isArray(args.steps)) {
    for (const item of args.steps) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const title = typeof record.title === "string" ? record.title.trim() : "";
      if (!title) continue;
      const given = typeof record.id === "string" ? record.id.trim() : "";
      const id = given || nextStepId([...existing, ...fromArray]);
      const note = typeof record.phase === "string" ? record.phase.trim() : undefined;
      fromArray.push({
        id,
        title,
        requirements: [],
        status: "pending",
        ...(note ? { notes: [note] } : {})
      });
    }
  }
  if (fromArray.length > 0) return fromArray;
  if (typeof args.title === "string" && args.title.trim()) {
    const id =
      typeof args.step_id === "string" && args.step_id.trim()
        ? args.step_id.trim()
        : nextStepId(existing);
    return [
      {
        id,
        title: args.title.trim(),
        requirements: [],
        status: "pending",
        ...(typeof args.phase === "string" ? { notes: [args.phase.trim()] } : {})
      }
    ];
  }
  return [];
}

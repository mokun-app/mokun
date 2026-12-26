import {
  formatSlicePlanMessage,
  insertSlice,
  parseWorkSlicesFromArgs,
  replanSlices,
  setActiveSliceIndex,
  type SlicePlanState
} from "./slice-orchestrator.js";
import { epochWithSliceState, sliceStateFromEpoch } from "./slice-view.js";
import { withoutRequestPlaceholder } from "./step-identity.js";
import type { WorkplanToolArgs } from "./tool.js";
import type { WorkplanEpoch } from "./types.js";

type SliceActionResult =
  | { ok: true; epoch: WorkplanEpoch; response: Record<string, unknown> }
  | { ok: false; error: string };

function replanSliceAction(
  epoch: WorkplanEpoch,
  current: SlicePlanState,
  args: WorkplanToolArgs
): SliceActionResult {
  let state = current;
  const patternWarnings: string[] = [];
  // Models invent `steps[]` (workplan step vocabulary) for slice replan —
  // accept as alias for `slices[]` so a near-miss does not wipe the plan.
  const rawSlices = args.slices ?? args.steps;
  const slices = parseWorkSlicesFromArgs(rawSlices, patternWarnings);
  if (slices.length === 0) {
    return {
      ok: false,
      error: "Provide slices[] (or steps[] alias) with id, title, and allowed_patterns."
    };
  }
  const activeIndex =
    typeof args.active_index === "number" && Number.isFinite(args.active_index)
      ? Math.floor(args.active_index)
      : state.activeIndex;
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  state = replanSlices(state, slices, { activeIndex });
  const nextEpoch = epochWithSliceState(withoutRequestPlaceholder(epoch), state);
  const baseMessage = reason
    ? `Slice plan replanned (${slices.length} slices). Reason: ${reason}`
    : `Slice plan replanned with ${slices.length} slice(s).`;
  return {
    ok: true,
    epoch: nextEpoch,
    response: {
      ok: true,
      action: "replan",
      next_state: state,
      summary: summarizeSlice(state),
      ...(patternWarnings.length > 0 ? { warnings: patternWarnings } : {}),
      message:
        patternWarnings.length > 0
          ? `${baseMessage} WARNING: ${patternWarnings.join(" ")}`
          : baseMessage,
      prompt_excerpt: formatSlicePlanMessage(state)
    }
  };
}

function insertSliceAction(
  epoch: WorkplanEpoch,
  current: SlicePlanState,
  args: WorkplanToolArgs
): SliceActionResult {
  let state = current;
  const patternWarnings: string[] = [];
  const rawSliceList = args.slice ? [args.slice] : (args.slices ?? args.steps);
  const parsed = parseWorkSlicesFromArgs(rawSliceList, patternWarnings);
  if (parsed.length !== 1) {
    return {
      ok: false,
      error: "Provide one slice object via slice{} or a single-item slices[]."
    };
  }
  const index =
    typeof args.index === "number" && Number.isFinite(args.index)
      ? Math.floor(args.index)
      : state.activeIndex + 1;
  state = insertSlice(state, index, parsed[0]!);
  const nextEpoch = epochWithSliceState(withoutRequestPlaceholder(epoch), state);
  const baseMessage = `Inserted slice "${parsed[0]!.title}" at index ${index}.`;
  return {
    ok: true,
    epoch: nextEpoch,
    response: {
      ok: true,
      action: "insert_slice",
      next_state: state,
      inserted_at: index,
      summary: summarizeSlice(state),
      ...(patternWarnings.length > 0 ? { warnings: patternWarnings } : {}),
      message:
        patternWarnings.length > 0
          ? `${baseMessage} WARNING: ${patternWarnings.join(" ")}`
          : baseMessage,
      prompt_excerpt: formatSlicePlanMessage(state)
    }
  };
}

function setActiveSliceAction(
  epoch: WorkplanEpoch,
  current: SlicePlanState,
  args: WorkplanToolArgs
): SliceActionResult {
  let state = current;
  if (typeof args.active_index !== "number" || !Number.isFinite(args.active_index)) {
    return { ok: false, error: "active_index is required for set_active." };
  }
  state = setActiveSliceIndex(state, Math.floor(args.active_index));
  const nextEpoch = epochWithSliceState(epoch, state);
  return {
    ok: true,
    epoch: nextEpoch,
    response: {
      ok: true,
      action: "set_active",
      next_state: state,
      summary: summarizeSlice(state),
      message: `Active slice set to index ${state.activeIndex}.`,
      prompt_excerpt: formatSlicePlanMessage(state)
    }
  };
}

export function applySliceAction(
  epoch: WorkplanEpoch,
  action: string,
  args: WorkplanToolArgs
): SliceActionResult {
  let state = sliceStateFromEpoch(epoch);
  if (!state && action !== "replan") {
    return {
      ok: false,
      error:
        "No slice plan yet. Start a large or greenfield task to bootstrap slices, or call replan with slices[]."
    };
  }
  if (!state) {
    state = { slices: [], activeIndex: 0 };
  }

  if (action === "replan") return replanSliceAction(epoch, state, args);
  if (action === "insert_slice") return insertSliceAction(epoch, state, args);
  if (action === "set_active") return setActiveSliceAction(epoch, state, args);

  return { ok: false, error: `Unknown action "${action}".` };
}

export function summarizeSlice(state: SlicePlanState): {
  slice_count: number;
  active_index: number;
  active_title: string | null;
} {
  const active = state.slices[state.activeIndex];
  return {
    slice_count: state.slices.length,
    active_index: state.activeIndex,
    active_title: active?.title ?? null
  };
}

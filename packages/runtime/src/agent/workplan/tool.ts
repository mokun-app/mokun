import { formatSlicePlanMessage, type SlicePlanState } from "./slice-orchestrator.js";
import { applySliceAction, summarizeSlice } from "./slice-tool-actions.js";
import { epochWithSliceState, sliceStateFromEpoch, stepHasSliceFields } from "./slice-view.js";
import { activeStepIdOf, isRequestPlaceholder } from "./step-identity.js";
import { applyStepAction, STEP_STATUS_MAP } from "./step-tool-actions.js";
import {
  activeWorkplanEpoch,
  emptyWorkplan,
  loadWorkplan,
  loadWorkplanOutcome,
  saveWorkplan,
  upsertWorkplanEpoch,
  workplanPath
} from "./store.js";
import { formatWorkplanPrompt } from "./render.js";
import type { Workplan, WorkplanEpoch, WorkplanScope, WorkplanStep } from "./types.js";
import { runSerialized } from "../../utils/keyed-serial.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * The single plan-authoring surface. Writes the Workplan epoch directly.
 */
export const WORKPLAN_TOOL_NAME = "workplan";

/** The action a call names; no action reads the plan. */
function workplanAction(args: { action?: unknown }): string {
  return typeof args.action === "string" ? args.action.trim().toLowerCase() : "status";
}

/** The first `count` whole lines of a rendered prompt. */
function firstLines(rendered: string, count: number): string {
  return rendered.split("\n").slice(0, count).join("\n");
}

const SLICE_ACTIONS = new Set(["replan", "insert_slice", "set_active"]);

export interface WorkplanToolArgs {
  action?: string;
  step_id?: string;
  title?: string;
  phase?: string;
  steps?: unknown;
  slice?: unknown;
  slices?: unknown;
  index?: number;
  active_index?: number;
  reason?: string;
}

/**
 * Load the workplan for a MUTATING tool path. A fresh empty workplan
 * is only legitimate when the store is genuinely absent (`missing`). A newer
 * schema version, an unmigratable legacy payload, or an I/O error must not be
 * replaced by an empty store — the tool reports the refusal instead.
 */
async function loadWorkplanForMutation(
  scope: WorkplanScope
): Promise<{ ok: true; workplan: Workplan } | { ok: false; error: string }> {
  const outcome = await loadWorkplanOutcome(scope);
  switch (outcome.state) {
    case "missing":
      return { ok: true, workplan: emptyWorkplan() };
    case "ok":
      return { ok: true, workplan: outcome.data };
    case "incompatible":
      return {
        ok: false,
        error:
          outcome.reason === "newer-schema"
            ? "Workplan store was written by a newer Mokun version; refusing to overwrite it with a fresh workplan."
            : "Workplan store uses an unsupported legacy format; refusing to overwrite it with a fresh workplan."
      };
    case "corrupt":
      return {
        ok: false,
        error:
          "Workplan store is corrupt; refusing to overwrite it with a fresh workplan until it has been recovered."
      };
    case "io":
      return {
        ok: false,
        error: `Workplan store could not be read (${unknownErrorMessage(outcome.cause)}); no workplan change was applied.`
      };
  }
}

export async function handleWorkplanToolCall(
  name: string,
  scope: WorkplanScope,
  args: WorkplanToolArgs
): Promise<string | null> {
  if (name !== WORKPLAN_TOOL_NAME) return null;
  return serializedOnPlan(scope, () => applyWorkplanAction(scope, args));
}

/** Load-change-save of one plan file, one caller at a time (parallel agents share it). */
function serializedOnPlan<T>(scope: WorkplanScope, task: () => Promise<T>): Promise<T> {
  return runSerialized(`workplan:${workplanPath(scope)}`, task);
}

async function applyWorkplanAction(scope: WorkplanScope, args: WorkplanToolArgs): Promise<string> {
  const action = workplanAction(args);

  const loaded = await loadWorkplanForMutation(scope);
  if (!loaded.ok) {
    return JSON.stringify({ ok: false, error: loaded.error });
  }
  const workplan = loaded.workplan;
  let epoch = ensureActiveEpoch(workplan);

  if (action === "status") {
    return JSON.stringify(statusPayload(epoch));
  }

  if (action === "plan") {
    const planned = applyFreshPlan(workplan, epoch, args);
    if (!planned.ok) return JSON.stringify(planned);
    await saveWorkplan(scope, planned.workplan);
    return JSON.stringify(planned.response);
  }

  if (action in STEP_STATUS_MAP || action === "add_step") {
    const result = applyStepAction(epoch, action, args);
    if (!result.ok) return JSON.stringify(result);
    epoch = { ...result.epoch, updatedAt: new Date().toISOString() };
    await saveWorkplan(scope, upsertWorkplanEpoch(workplan, epoch));
    return JSON.stringify(result.response);
  }

  if (SLICE_ACTIONS.has(action)) {
    const result = applySliceAction(epoch, action, args);
    if (!result.ok) return JSON.stringify(result);
    epoch = result.epoch;
    await saveWorkplan(scope, upsertWorkplanEpoch(workplan, epoch));
    return JSON.stringify(result.response);
  }

  return JSON.stringify({
    ok: false,
    error:
      `Unknown workplan action "${action}". Steps: add_step, start_step, complete_step, ` +
      `cancel_step. Slices: replan, insert_slice, set_active. Fresh plan: plan. Or status.`
  });
}

/**
 * `plan` is the model's declaration of a fresh plan for the request in front
 * of it: the previous plan's epoch is superseded (its goal, layout and spec
 * sources carry over) and the given steps / slices become the new epoch. The
 * amend actions (add_step, replan, insert_slice) never retire anything.
 */
function applyFreshPlan(
  workplan: Workplan,
  prior: WorkplanEpoch,
  args: WorkplanToolArgs
):
  | { ok: true; workplan: Workplan; response: Record<string, unknown> }
  | { ok: false; error: string } {
  const hasSlices = args.slices !== undefined || args.slice !== undefined;
  const hasSteps = args.steps !== undefined || typeof args.title === "string";
  if (!hasSlices && !hasSteps) {
    return {
      ok: false,
      error:
        "plan needs steps[] (or title) and/or slices[] to start a fresh plan. " +
        "Read the current plan with action=status; amend it with add_step, replan or insert_slice."
    };
  }
  const now = new Date().toISOString();
  const retired = prior.steps.length > 0 && !prior.steps.every(isRequestPlaceholder);
  let epoch: WorkplanEpoch = retired
    ? {
        id: `epoch-${Date.now()}`,
        goal: prior.goal,
        openedAt: now,
        updatedAt: now,
        status: "active",
        steps: [],
        layout: prior.layout,
        conventions: prior.conventions,
        ...(prior.specSources ? { specSources: prior.specSources } : {})
      }
    : prior;
  const response: Record<string, unknown> = { ok: true, action: "plan" };
  if (hasSteps) {
    const added = applyStepAction(epoch, "add_step", args);
    if (!added.ok) return added;
    epoch = added.epoch;
    response.added = added.response.added;
  }
  if (hasSlices) {
    const replanned = applySliceAction(epoch, "replan", {
      ...args,
      steps: undefined,
      slices: args.slices ?? [args.slice]
    });
    if (!replanned.ok) return replanned;
    epoch = replanned.epoch;
    Object.assign(response, replanned.response, { action: "plan" });
  }
  if (retired) {
    response.superseded_step_ids = prior.steps.map((step) => step.id);
    response.message =
      `Started a fresh plan; the previous plan (${prior.steps.length} step(s)) is superseded.` +
      " Use add_step / replan / insert_slice to amend this one.";
  }
  epoch = { ...epoch, updatedAt: now };
  const epochs = workplan.epochs.map((candidate) =>
    retired && candidate.id === prior.id
      ? { ...candidate, status: "superseded" as const, updatedAt: now }
      : candidate
  );
  return {
    ok: true,
    workplan: upsertWorkplanEpoch({ ...workplan, epochs }, epoch),
    response
  };
}

function ensureActiveEpoch(workplan: Workplan): WorkplanEpoch {
  const existing = activeWorkplanEpoch(workplan);
  if (existing) return existing;
  const now = new Date().toISOString();
  return {
    id: `epoch-${Date.now()}`,
    goal: "",
    openedAt: now,
    updatedAt: now,
    status: "active",
    steps: [],
    layout: [],
    conventions: []
  };
}

function statusPayload(epoch: WorkplanEpoch): Record<string, unknown> {
  const sliceState = sliceStateFromEpoch(epoch);
  const planSteps = epoch.steps.filter((step) => !stepHasSliceFields(step));
  const counted = planSteps.filter((step) => step.status !== "cancelled");
  const done = counted.filter((step) => step.status === "done").length;
  return {
    ok: true,
    valid_step_ids: epoch.steps.map((step) => step.id),
    active_step_id: activeStepIdOf(epoch) ?? null,
    steps: {
      ok: true,
      active: planSteps.length > 0,
      ...(planSteps.length > 0
        ? {
            progress: `${done}/${counted.length}`,
            prompt_excerpt: firstLines(formatWorkplanPrompt(epoch), 20)
          }
        : { message: "No steps yet. Add them with action=add_step (steps[] or title)." })
    },
    slices: sliceState
      ? {
          ok: true,
          active: true,
          summary: summarizeSlice(sliceState),
          prompt_excerpt: firstLines(formatSlicePlanMessage(sliceState), 22)
        }
      : {
          ok: true,
          active: false,
          message:
            "No slice plan yet. Author one with action=replan and slices[] (or plan for a fresh plan)."
        }
  };
}

/**
 * Persist a derived SlicePlanState onto the active epoch (single write-back path).
 * Call after every in-memory mutation of `loopCtx.plan.slicePlanState`.
 */
export async function updateActiveEpochSliceState(
  scope: WorkplanScope,
  state: SlicePlanState,
  /** Step id → whether it now carries the unverified mark; other steps keep theirs. */
  unverified: ReadonlyMap<string, boolean> = new Map()
): Promise<WorkplanEpoch> {
  return serializedOnPlan(scope, async () => {
    const workplan = (await loadWorkplan(scope)) ?? emptyWorkplan();
    const epoch = markUnverified(
      epochWithSliceState(ensureActiveEpoch(workplan), state),
      unverified
    );
    await saveWorkplan(scope, upsertWorkplanEpoch(workplan, epoch));
    return epoch;
  });
}

function markUnverified(epoch: WorkplanEpoch, marks: ReadonlyMap<string, boolean>): WorkplanEpoch {
  const steps = epoch.steps.map((step) => {
    const mark = marks.get(step.id);
    if (mark === undefined) return step;
    const next = { ...step };
    if (mark) next.unverified = true;
    else delete next.unverified;
    return next;
  });
  return { ...epoch, steps };
}

/** The steps of the active plan that were left behind unverified. */
export async function unverifiedSteps(scope: WorkplanScope): Promise<WorkplanStep[]> {
  const workplan = await loadWorkplan(scope);
  const epoch = workplan ? activeWorkplanEpoch(workplan) : null;
  return epoch?.steps.filter((step) => step.unverified) ?? [];
}

/**
 * Apply a workplan tool JSON result onto loop slice state.
 *
 * Only responses that carry `next_state` update the loop. Echoing the prior
 * loop state on complete/start (which historically omitted `next_state`) made
 * post-effects look like an update and clobber the epoch the tool just saved —
 * leaving activeStepId on runnable-core while modular-core was already active
 * (website_solar6 class).
 */
export function applyWorkplanToolResult(
  _loopState: SlicePlanState | null,
  rawContent: string
): SlicePlanState | null {
  try {
    const parsed = JSON.parse(rawContent) as {
      ok?: boolean;
      next_state?: SlicePlanState;
    };
    if (
      parsed.ok &&
      parsed.next_state &&
      Array.isArray(parsed.next_state.slices) &&
      typeof parsed.next_state.activeIndex === "number"
    ) {
      return parsed.next_state;
    }
  } catch (error) {
    noteSuppressedError("tool.applyWorkplanToolResult", error, "probe");
  }
  return null;
}

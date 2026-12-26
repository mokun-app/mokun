import {
  isInventedBrownfieldDefaultPlan,
  type SlicePlanState
} from "../../workplan/slice-orchestrator.js";
import {
  formatSpecMarkdownHarnessMessage,
  type TaskHarnessContext
} from "../../greenfield-task-detection.js";
import type { ProjectLayerBlock } from "../../project-layer-renderer.js";
import type { HarnessContextStrictness } from "../../policy/harness-strictness.js";
import {
  activeWorkplanEpoch,
  ensureWorkplanForSubmit,
  formatWorkplanPrompt,
  projectWorkplanStepStatuses,
  sliceStateFromEpoch,
  updateActiveEpochSliceState,
  workplanStepProgress,
  type WorkplanStepProgress
} from "../../workplan/index.js";
import {
  applySpecSummaryToEpoch,
  seedImplementationSteps,
  shouldEnableImplementationPlanSteps
} from "../../workplan/bootstrap-steps.js";
import { loadWorkplan, saveWorkplan, upsertWorkplanEpoch } from "../../workplan/store.js";
import { REQUEST_PLACEHOLDER_STEP_ID } from "../../workplan/step-identity.js";
import type { Workplan, WorkplanEpoch, WorkplanScope } from "../../workplan/types.js";
import type { LoopTurnContext } from "./loop-turn-context.js";

/**
 * The submit's workplan as bootstrap mutates it. Workplan is the sole authored
 * plan store; slices, spec summary and implementation steps all land in
 * its active epoch.
 */
export interface SubmitWorkplanCursor {
  workspaceRoot: string;
  scope: WorkplanScope;
  userMessage: string;
  harness: TaskHarnessContext;
  workplan: Workplan;
  epoch: WorkplanEpoch | null;
}

/** Ensure the submit's epoch (acceptance requirements + migration). */
export async function openSubmitWorkplan(options: {
  scope: WorkplanScope;
  userMessage: string;
  harness: TaskHarnessContext;
}): Promise<SubmitWorkplanCursor> {
  const workplan = await ensureWorkplanForSubmit(options.scope, options.userMessage);
  return {
    workspaceRoot: options.scope.workspaceRoot,
    scope: options.scope,
    userMessage: options.userMessage,
    harness: options.harness,
    workplan,
    epoch: activeWorkplanEpoch(workplan)
  };
}

function isDroppableInventedDefault(
  slices: SlicePlanState | null,
  harness: TaskHarnessContext
): boolean {
  return (
    slices != null &&
    isInventedBrownfieldDefaultPlan(slices.slices) &&
    harness.occupancy === "existing" &&
    !harness.greenfield
  );
}

async function writeEpochSliceState(
  cursor: SubmitWorkplanCursor,
  sliceState: SlicePlanState
): Promise<void> {
  cursor.epoch = await updateActiveEpochSliceState(cursor.scope, sliceState);
  cursor.workplan = (await loadWorkplan(cursor.scope)) ?? cursor.workplan;
}

/**
 * Slice view for this submit. Slices exist only when the model authored them
 * through `workplan` (replan / insert_slice); the harness never invents them
 * from the request. Persisted invented defaults from older epochs are cleared.
 */
export async function resolveSubmitSlicePlan(
  cursor: SubmitWorkplanCursor
): Promise<SlicePlanState | null> {
  const { harness } = cursor;
  if (harness.largeTask) {
    // Persist across "continue" / follow-up submits: model-authored slices on
    // the active epoch stay; explicit `workplan` replan is the only rewrite path.
    const existingSlices = cursor.epoch ? sliceStateFromEpoch(cursor.epoch) : null;
    if (isDroppableInventedDefault(existingSlices, harness)) {
      await writeEpochSliceState(cursor, { slices: [], activeIndex: 0 });
      return null;
    }
    return existingSlices && existingSlices.slices.length > 0 ? existingSlices : null;
  }
  if (cursor.epoch) {
    // Follow-ups keep the active epoch's slice view.
    const restored = sliceStateFromEpoch(cursor.epoch);
    if (restored && isDroppableInventedDefault(restored, harness)) {
      await writeEpochSliceState(cursor, { slices: [], activeIndex: 0 });
      return null;
    }
    return restored;
  }
  return null;
}

async function ensureCursorEpoch(cursor: SubmitWorkplanCursor): Promise<void> {
  if (cursor.epoch) return;
  cursor.workplan = await ensureWorkplanForSubmit(cursor.scope, cursor.userMessage);
  cursor.epoch = activeWorkplanEpoch(cursor.workplan);
}

async function saveCursorEpoch(cursor: SubmitWorkplanCursor, epoch: WorkplanEpoch): Promise<void> {
  cursor.epoch = epoch;
  cursor.workplan = upsertWorkplanEpoch(cursor.workplan, epoch);
  await saveWorkplan(cursor.scope, cursor.workplan);
}

/** Spec markdown named in the request: harness block + spec summary on the epoch. */
export async function applySubmitSpecSources(
  cursor: SubmitWorkplanCursor,
  strictness: HarnessContextStrictness,
  layerBlocks: ProjectLayerBlock[]
): Promise<void> {
  const specPaths = cursor.harness.specMarkdownPaths;
  if (specPaths.length === 0) return;
  layerBlocks.push({
    id: "spec-harness",
    priority: 2,
    text: formatSpecMarkdownHarnessMessage(specPaths, strictness)
  });
  await ensureCursorEpoch(cursor);
  if (cursor.epoch) {
    await saveCursorEpoch(
      cursor,
      await applySpecSummaryToEpoch(cursor.workspaceRoot, cursor.epoch, specPaths)
    );
  }
}

/** Seeds implementation steps when no slice plan owns the work; returns the enabled flag. */
export async function seedSubmitImplementationPlan(
  cursor: SubmitWorkplanCursor,
  options: {
    slicePlanActive: boolean;
    pendingTodoCount: number;
  }
): Promise<boolean> {
  const { harness } = cursor;
  const wantsImplSteps =
    !options.slicePlanActive &&
    shouldEnableImplementationPlanSteps({
      pendingTodoCount: options.pendingTodoCount,
      occupancy: harness.occupancy,
      greenfield: harness.greenfield,
      hasPlanSteps: Boolean(
        cursor.epoch?.steps.some(
          (s) =>
            s.id !== REQUEST_PLACEHOLDER_STEP_ID &&
            s.id !== "acceptance" &&
            !s.id.startsWith("acceptance:") &&
            !Array.isArray(s.allowedPatterns)
        )
      )
    });
  if (wantsImplSteps) {
    await ensureCursorEpoch(cursor);
    if (!cursor.epoch) return false;
    await saveCursorEpoch(
      cursor,
      seedImplementationSteps(cursor.epoch, {
        userMessage: cursor.userMessage,
        servingClass: harness.servingClass
      })
    );
    return true;
  }
  return Boolean(
    cursor.epoch?.steps.some(
      (s) => !Array.isArray(s.allowedPatterns) && s.id !== REQUEST_PLACEHOLDER_STEP_ID
    )
  );
}

/** Workplan prompt block — skipped on an empty tree with nothing planned. */
export function workplanLayerBlock(
  ctx: Pick<LoopTurnContext, "plan" | "bootstrapRecord" | "files">,
  cursor: SubmitWorkplanCursor
): ProjectLayerBlock | null {
  const { epoch } = cursor;
  if (
    !epoch ||
    !(
      cursor.harness.occupancy !== "empty" ||
      ctx.plan.slicePlanState ||
      ctx.bootstrapRecord.implementationPlanEnabled ||
      (epoch.specSources?.length ?? 0) > 0
    )
  ) {
    return null;
  }
  return {
    id: WORKPLAN_LAYER_BLOCK_ID,
    priority: 1,
    text: renderWorkplanPrompt(
      epoch,
      cursor.workspaceRoot,
      ctx.files.filesModifiedThisSession.keys()
    )
  };
}

/** Project-layer id of the workplan block (bootstrap render and live re-render). */
export const WORKPLAN_LAYER_BLOCK_ID = "workplan";

/** The workplan block text with the typed step statuses it was rendered from. */
export interface RenderedWorkplan {
  prompt: string;
  steps: WorkplanStepProgress[];
}

/** The one workplan render: epoch + statuses projected from this run's writes. */
export function renderWorkplan(
  epoch: WorkplanEpoch,
  workspaceRoot: string,
  filesModifiedThisSession: Iterable<string>
): RenderedWorkplan {
  const projected = projectWorkplanStepStatuses({ epoch, workspaceRoot, filesModifiedThisSession });
  return {
    prompt: formatWorkplanPrompt(epoch, { projectedStatuses: projected }),
    steps: workplanStepProgress(epoch, projected)
  };
}

export function renderWorkplanPrompt(
  epoch: WorkplanEpoch,
  workspaceRoot: string,
  filesModifiedThisSession: Iterable<string>
): string {
  return renderWorkplan(epoch, workspaceRoot, filesModifiedThisSession).prompt;
}

interface LiveWorkplanCtx {
  readonly activeWorkplanEpoch: WorkplanEpoch | null;
  readonly workplanScope: WorkplanScope;
  readonly filesModifiedThisSession: ReadonlyMap<string, string>;
}

/**
 * The submit's workplan as the store holds it NOW. `workplan` tool calls and
 * evidence-driven slice advances persist to the store; the bootstrap block and
 * `loopCtx.plan.activeWorkplanEpoch` can both be older. Null when this submit has
 * no workplan.
 */
export async function renderLiveWorkplan(ctx: LiveWorkplanCtx): Promise<RenderedWorkplan | null> {
  const known = ctx.activeWorkplanEpoch;
  if (!known) return null;
  let epoch: WorkplanEpoch = known;
  try {
    const stored = await loadWorkplan(ctx.workplanScope);
    const live = stored ? activeWorkplanEpoch(stored) : null;
    if (live && live.id === known.id) epoch = live;
  } catch (error) {
    console.warn("[workplan] live workplan load failed; rendering the submit snapshot.", error);
  }
  return renderWorkplan(
    epoch,
    ctx.workplanScope.workspaceRoot,
    ctx.filesModifiedThisSession.keys()
  );
}

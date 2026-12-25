/**
 * Plan-completion plane: when slice/workplan evidence says the plan is
 * satisfied, stop steering toward more work. Success must not keep saying
 * "Continue…" / "keep writing" — that class left greenfield runs thrashing
 * after verify passed (website_solar3).
 *
 * Also owns the **structural yield obligation** for unfinished slices: text-only
 * Done is not allowed while a later slice can still unlock or the active slice
 * lacks acceptance evidence (peer harnesses end on "no tool calls"; Mokun adds
 * this plan-state gate so partial-slice summaries cannot end the run).
 */

import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import type { RequirementStore } from "./evidence/requirement-store.js";
import {
  checkBackingTool,
  parseHarnessCheckFromAcceptance,
  evaluateSliceAcceptanceFromEvidence,
  type SliceAcceptanceResult
} from "./slice-acceptance.js";
import type { AdvisoryRunControl } from "./orchestrator/phases/run-control-types.js";
import {
  canAdvanceSlice,
  getActiveSlice,
  type SlicePlanState
} from "./workplan/slice-orchestrator.js";

export interface PlanCompletionInput {
  workspaceRoot: string;
  changedFiles: string[];
  evidenceLedger: EvidenceLedger;
  slicePlanState: SlicePlanState | null;
  requirementStore?: RequirementStore;
  /** Same registry filter the done gate applies. */
  registryToolNames?: string[];
  /**
   * The final verification tier has not run yet and will produce check evidence:
   * a last slice that only lacks that evidence is pending, not open work.
   */
  evidenceMayArrive?: boolean;
}

export interface PlanCompletionResult {
  complete: boolean;
  reason: string;
  activeSliceId?: string;
  sliceAcceptance?: SliceAcceptanceResult;
}

export type OpenPlanWorkItem = {
  status: "pending" | "in_progress";
  content: string;
  /** Tools whose passing run the active slice still lacks; the work is to run them, not to write. */
  missingChecks?: string[];
};

export interface StructuralPlanOpenWork {
  openWork: OpenPlanWorkItem[];
  /** The active slice's checks pass, so stale bookkeeping is plausible. This
   * does not attest that any later semantic slice is implemented. */
  reconciliationAvailable: boolean;
  /** The last slice only lacks check evidence the final verification tier may still produce. */
  evidencePending?: boolean;
}

/**
 * Remaining slice/plan work that structurally blocks text-only Done.
 * Empty when there is no slice plan (no invented obligation) or the plan is
 * on its last slice with nothing left to unlock — last-slice acceptance is
 * checked via {@link evaluatePlanCompletion}.
 */
export function listOpenPlanWorkItems(state: SlicePlanState | null): OpenPlanWorkItem[] {
  if (!state || state.slices.length === 0) return [];
  if (!canAdvanceSlice(state)) return [];
  return state.slices.slice(state.activeIndex).map((slice, offset) => ({
    status: offset === 0 ? ("in_progress" as const) : ("pending" as const),
    content: `Slice: ${slice.title}`
  }));
}

/** Checks the slice actually declared — not an implicit workspace_verify_project. */
function inPlayRequiredChecks(slice: {
  requiredHarnessChecks?: string[];
  acceptanceChecks: string[];
}): string[] {
  if (slice.requiredHarnessChecks && slice.requiredHarnessChecks.length > 0) {
    return [...slice.requiredHarnessChecks];
  }
  return [
    ...new Set(
      slice.acceptanceChecks
        .map(parseHarnessCheckFromAcceptance)
        .filter((check): check is NonNullable<typeof check> => check !== null)
    )
  ];
}

/**
 * True when the active slice cannot advance further and its required harness
 * evidence is fresh. Workplan missing-checks for *future* steps do not block
 * this mid-loop signal — those still gate finalize via evaluateStrictDoneGate
 * and the structural yield gate ({@link listOpenPlanWorkItems}).
 */
export async function evaluatePlanCompletion(
  input: PlanCompletionInput
): Promise<PlanCompletionResult> {
  const state = input.slicePlanState;
  if (!state || state.slices.length === 0) {
    return { complete: false, reason: "no_slice_plan" };
  }
  if (canAdvanceSlice(state)) {
    return { complete: false, reason: "slice_can_advance" };
  }

  const active = getActiveSlice(state);
  if (!active) {
    return { complete: false, reason: "no_active_slice" };
  }

  if (inPlayRequiredChecks(active).length === 0) {
    return {
      complete: true,
      reason: "last_slice_satisfied",
      activeSliceId: active.id
    };
  }

  const sliceAcceptance = await evaluateSliceAcceptanceFromEvidence({
    slice: active,
    ledger: input.evidenceLedger,
    workspaceRoot: input.workspaceRoot,
    changedFiles: input.changedFiles,
    ...(input.requirementStore ? { requirements: input.requirementStore } : {}),
    ...(input.registryToolNames ? { registryToolNames: input.registryToolNames } : {})
  });
  if (!sliceAcceptance.satisfied) {
    return {
      complete: false,
      reason: "active_slice_unsatisfied",
      activeSliceId: active.id,
      sliceAcceptance
    };
  }

  // Mid-loop completion is last-slice acceptance. Full workplan evidence still
  // gates finalize via evaluateStrictDoneGate — do not re-require prior-slice
  // checks here or a stale core smoke blocks [PLAN COMPLETE] forever.
  return {
    complete: true,
    reason: "last_slice_satisfied",
    activeSliceId: active.id,
    sliceAcceptance
  };
}

/**
 * Classify unfinished plan state without letting one global check greenwash
 * several semantically distinct future slices.
 *
 * Fresh evidence can prove that the current disk passed the active slice's
 * declared checks. It cannot prove which narrative/feature slice the model
 * actually implemented, nor cover future slices, because evidence records do
 * not carry slice ids. Therefore the cursor remains open and the completion
 * plane offers truthful plan reconciliation alongside ordinary implementation.
 */
export async function classifyStructuralPlanOpenWork(
  input: PlanCompletionInput
): Promise<StructuralPlanOpenWork> {
  const state = input.slicePlanState;
  if (!state || state.slices.length === 0) {
    return { openWork: [], reconciliationAvailable: false };
  }

  const remaining = listOpenPlanWorkItems(state);
  if (remaining.length === 0) {
    const completion = await evaluatePlanCompletion(input);
    if (completion.complete || completion.reason === "no_slice_plan") {
      return { openWork: [], reconciliationAvailable: false };
    }
    if (input.evidenceMayArrive && completion.reason === "active_slice_unsatisfied") {
      return { openWork: [], reconciliationAvailable: false, evidencePending: true };
    }
    const missingChecks = (completion.sliceAcceptance?.missing ?? []).map(checkBackingTool);
    const where = completion.activeSliceId != null ? ` (${completion.activeSliceId})` : "";
    const title =
      missingChecks.length > 0
        ? `Active slice incomplete${where}: no passing ${missingChecks.join(", ")} yet`
        : `Active slice incomplete${where}: ${completion.reason}`;
    return {
      openWork: [
        {
          status: "in_progress",
          content: title,
          ...(missingChecks.length > 0 ? { missingChecks } : {})
        }
      ],
      reconciliationAvailable: false
    };
  }

  const active = getActiveSlice(state);
  const activeChecks = active ? inPlayRequiredChecks(active) : [];
  const activeAcceptance =
    active && activeChecks.length > 0
      ? await evaluateSliceAcceptanceFromEvidence({
          slice: active,
          ledger: input.evidenceLedger,
          workspaceRoot: input.workspaceRoot,
          changedFiles: input.changedFiles,
          ...(input.requirementStore ? { requirements: input.requirementStore } : {}),
          ...(input.registryToolNames ? { registryToolNames: input.registryToolNames } : {})
        })
      : null;
  return {
    openWork: remaining,
    reconciliationAvailable: activeAcceptance?.satisfied === true
  };
}

/** The last slice has fresh acceptance evidence: ask for the summary, not for more work. */
export function planCompleteAdvisory(result: PlanCompletionResult): AdvisoryRunControl {
  const id = result.activeSliceId ? ` (\`${result.activeSliceId}\`)` : "";
  return {
    kind: "advisory",
    family: "task_follow_up",
    summary: `The active slice${id} has fresh acceptance evidence and there is no further slice to unlock.`,
    requiredNextAction:
      "stop implementing and reply with a short user-facing summary of what was built and how to open/use it",
    forbiddenPatterns: ["write/edit tool calls unless the user asks for changes"]
  };
}

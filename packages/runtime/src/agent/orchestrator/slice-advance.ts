import type { EvidenceLedger } from "../evidence/evidence-ledger.js";
import type { RequirementStore } from "../evidence/requirement-store.js";
import { evaluatePlanCompletion, planCompleteAdvisory } from "../plan-completion.js";
import {
  evaluateSliceAcceptanceFromEvidence,
  sliceAcceptanceAdvisory
} from "../slice-acceptance.js";
import {
  advanceSlice,
  canAdvanceSlice,
  getActiveSlice,
  type SlicePlanState
} from "../slice-orchestrator.js";
import { formatWorkplanPrompt } from "../workplan/render.js";
import { updateActiveEpochSliceState } from "../workplan/tool.js";
import type { WorkplanScope } from "../workplan/types.js";
import { classifyToolResultOutcome } from "../tool-result-outcome.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { AdvisoryRunControl } from "./phases/types.js";

/** A steer the caller serves as a run-control (`sink.addStructuredControl(key, state, { oneShot: true })`). */
export interface SliceControl {
  key: string;
  state: AdvisoryRunControl;
}

export interface SliceAdvanceResult {
  advanced: boolean;
  nextState: SlicePlanState;
  systemMessage?: string;
  control?: SliceControl;
}

const SLICE_EVIDENCE_TRIGGER_TOOLS = new Set([
  "workspace_verify_project",
  "workspace_web_smoke",
  "workspace_integration_check",
  "workspace_browser_verify",
  "behavioral_verify"
]);

export function isSliceEvidenceTriggerTool(toolName: string): boolean {
  return SLICE_EVIDENCE_TRIGGER_TOOLS.has(toolName);
}

/** AUTO VERIFY results use the same evidence consumer as model-called verify tools. */
export async function tryAdvanceSliceFromAutoVerify(options: {
  slicePlanState: SlicePlanState;
  ledger: EvidenceLedger;
  workspaceRoot: string;
  /** The conversation's plan the advanced slice is written back to. */
  workplanScope: WorkplanScope;
  changedFiles: string[];
  requirements?: RequirementStore;
  results: ReadonlyArray<{
    check: string;
    success: boolean;
    /** Infrastructure soft-skip carries `success: true` — skip is not pass. */
    skipped?: boolean | undefined;
    summary?: string | undefined;
  }>;
  registryToolNames?: string[];
}): Promise<SliceAdvanceResult> {
  const trigger = options.results.find(
    (result) =>
      result.success && result.skipped !== true && isSliceEvidenceTriggerTool(result.check)
  );
  if (!trigger) {
    return { advanced: false, nextState: options.slicePlanState };
  }
  return tryAdvanceSliceFromEvidence({
    slicePlanState: options.slicePlanState,
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    workplanScope: options.workplanScope,
    changedFiles: options.changedFiles,
    triggerToolName: trigger.check,
    triggerContent: JSON.stringify({
      success: true,
      ...(trigger.summary ? { summary: trigger.summary } : {})
    }),
    ...(options.requirements ? { requirements: options.requirements } : {}),
    ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
  });
}

function parseToolSucceeded(toolName: string, content: string): boolean {
  const outcome = classifyToolResultOutcome(content);
  if (outcome.status === "blocked" || outcome.status === "failure") return false;

  if (toolName === "workspace_verify_project") {
    try {
      const parsed = JSON.parse(content) as { success?: boolean; partial?: boolean };
      return parsed.success === true && parsed.partial !== true;
    } catch {
      // Glyph-only verify text goes through the outcome plane (no parallel [✓] reader).
      return outcome.status === "success" && !/partial/i.test(content);
    }
  }
  try {
    const parsed = JSON.parse(content) as {
      success?: boolean;
      behavioral_complete?: boolean;
    };
    if (typeof parsed.success === "boolean") {
      if (toolName === "workspace_browser_verify" || toolName === "behavioral_verify") {
        return parsed.success === true && parsed.behavioral_complete !== false;
      }
      return parsed.success === true;
    }
  } catch (error) {
    noteSuppressedError("slice-advance.parseToolSucceeded", error, "probe");
  }
  return outcome.status === "success";
}

/**
 * Advance the active slice when its required harness evidence is fresh — not
 * only after workspace_verify_project. On the last slice, emit
 * a plan-complete control instead of "Continue…".
 */
export async function tryAdvanceSliceFromEvidence(options: {
  slicePlanState: SlicePlanState;
  ledger: EvidenceLedger;
  workspaceRoot: string;
  /** The conversation's plan the advanced slice is written back to. */
  workplanScope: WorkplanScope;
  changedFiles: string[];
  requirements?: RequirementStore;
  triggerToolName: string;
  triggerContent: string;
  /** Same registry filter the done gate applies. */
  registryToolNames?: string[];
}): Promise<SliceAdvanceResult> {
  const { slicePlanState, triggerToolName, triggerContent } = options;
  if (!isSliceEvidenceTriggerTool(triggerToolName)) {
    return { advanced: false, nextState: slicePlanState };
  }
  if (!parseToolSucceeded(triggerToolName, triggerContent)) {
    return { advanced: false, nextState: slicePlanState };
  }

  if (!canAdvanceSlice(slicePlanState)) {
    const completion = await evaluatePlanCompletion({
      workspaceRoot: options.workspaceRoot,
      changedFiles: options.changedFiles,
      evidenceLedger: options.ledger,
      slicePlanState,
      ...(options.requirements ? { requirementStore: options.requirements } : {}),
      ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
    });
    if (completion.complete) {
      return {
        advanced: false,
        nextState: slicePlanState,
        control: { key: "plan-complete", state: planCompleteAdvisory(completion) }
      };
    }
    return { advanced: false, nextState: slicePlanState };
  }

  const activeSlice = getActiveSlice(slicePlanState);
  if (!activeSlice) {
    return { advanced: false, nextState: slicePlanState };
  }

  const acceptance = await evaluateSliceAcceptanceFromEvidence({
    slice: activeSlice,
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    changedFiles: options.changedFiles,
    ...(options.requirements ? { requirements: options.requirements } : {}),
    ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
  });

  if (!acceptance.satisfied) {
    // Only surface the blocker when verify_project claimed success but evidence is incomplete.
    if (triggerToolName === "workspace_verify_project") {
      return {
        advanced: false,
        nextState: slicePlanState,
        control: {
          key: "slice-acceptance",
          state: sliceAcceptanceAdvisory(activeSlice, acceptance)
        }
      };
    }
    return { advanced: false, nextState: slicePlanState };
  }

  const nextState = advanceSlice(slicePlanState);
  const nextSlice = getActiveSlice(nextState);
  const epoch = await updateActiveEpochSliceState(options.workplanScope, nextState);

  const nudge = nextSlice
    ? "\n\nEvidence advanced the slice — continue only if this slice still needs work. " +
      "Update the todo list if you bookkeep."
    : "";

  return {
    advanced: true,
    nextState,
    systemMessage: `${formatWorkplanPrompt(epoch)}\n\nPrevious slice verified. Continue with the active slice only.${nudge}`
  };
}

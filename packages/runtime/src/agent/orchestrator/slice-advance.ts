import { leadingJsonText } from "../../utils/json-in-text.js";
import type { EvidenceLedger } from "../evidence/evidence-ledger.js";
import type { RequirementStore } from "../evidence/requirement-store.js";
import { outcomeFromVerificationResult } from "../evidence/verification-evidence.js";
import { hasFreshUnrunTestsOnly } from "../evidence/verification-freshness.js";
import { evaluatePlanCompletion, planCompleteAdvisory } from "../plan-completion.js";
import {
  evaluateSliceAcceptanceFromEvidence,
  sliceAcceptanceAdvisory,
  type SliceAcceptanceResult
} from "../slice-acceptance.js";
import {
  advanceSlice,
  canAdvanceSlice,
  getActiveSlice,
  type SlicePlanState,
  type WorkSlice
} from "../workplan/slice-orchestrator.js";
import { formatWorkplanPrompt } from "../workplan/render.js";
import { workSliceFromStep } from "../workplan/slice-view.js";
import { unverifiedSteps, updateActiveEpochSliceState } from "../workplan/tool.js";
import type { WorkplanScope } from "../workplan/types.js";
import { classifyToolResultOutcome } from "../../tools/tool-result/tool-result-outcome.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { AdvisoryRunControl } from "./phases/run-control-types.js";
import type { RunControlKey } from "./run-control-keys.js";

/** A steer the caller serves as a run-control (`sink.addStructuredControl(key, state, { oneShot: true })`). */
export interface SliceControl {
  key: RunControlKey;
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
    notChecked?: readonly unknown[] | undefined;
  }>;
  registryToolNames?: string[];
}): Promise<SliceAdvanceResult> {
  const passed = options.results.find(
    (result) =>
      result.success && result.skipped !== true && isSliceEvidenceTriggerTool(result.check)
  );
  // A verdict with parts not checked may still be "only the tests could not
  // run"; the evidence ledger says which.
  const trigger =
    passed ??
    options.results.find(
      (result) => result.check === "workspace_verify_project" && result.notChecked?.length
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
      ...(passed ? { success: true } : { partial: true, unrun_tests_only: true }),
      ...(trigger.summary ? { summary: trigger.summary } : {})
    }),
    ...(options.requirements ? { requirements: options.requirements } : {}),
    ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
  });
}

/** A verify result that is partial only because the tests cannot run here. */
export function reportsUnrunTestsOnly(content: string): boolean {
  return outcomeFromVerificationResult(content).unrunTestsOnly === true;
}

interface SliceEvidenceOptions {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  changedFiles: string[];
}

/** Every open check is the project verify, and it is open only for tests that cannot run. */
async function acceptsUnverified(
  options: SliceEvidenceOptions,
  acceptance: SliceAcceptanceResult
): Promise<boolean> {
  return (
    acceptance.missing.every((check) => check === "workspace_verify_project") &&
    (await hasFreshUnrunTestsOnly({
      ledger: options.ledger,
      workspaceRoot: options.workspaceRoot,
      checkId: "workspace_verify_project",
      subjects: options.changedFiles
    }))
  );
}

/** A later real pass takes the unverified mark off the slices it covers. */
async function clearVerifiedMarks(
  options: SliceEvidenceOptions & {
    slicePlanState: SlicePlanState;
    workplanScope: WorkplanScope;
    registryToolNames?: string[];
  }
): Promise<void> {
  const verified = new Map<string, boolean>();
  for (const step of await unverifiedSteps(options.workplanScope)) {
    const acceptance = await evaluateSliceAcceptanceFromEvidence({
      slice: workSliceFromStep(step),
      ledger: options.ledger,
      workspaceRoot: options.workspaceRoot,
      changedFiles: options.changedFiles,
      ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
    });
    if (acceptance.satisfied) verified.set(step.id, false);
  }
  if (verified.size > 0) {
    await updateActiveEpochSliceState(options.workplanScope, options.slicePlanState, verified);
  }
}

/**
 * The last slice has nothing to advance to: it is marked where it stands when
 * only unrun tests keep it open, else the plan may be complete.
 */
async function settleLastSlice(
  options: SliceEvidenceOptions & {
    slicePlanState: SlicePlanState;
    workplanScope: WorkplanScope;
    requirements?: RequirementStore;
    registryToolNames?: string[];
  }
): Promise<SliceAdvanceResult> {
  const { slicePlanState } = options;
  const unmoved = { advanced: false, nextState: slicePlanState };
  const slice = getActiveSlice(slicePlanState);
  if (slice) {
    const acceptance = await evaluateSliceAcceptanceFromEvidence({
      slice,
      ledger: options.ledger,
      workspaceRoot: options.workspaceRoot,
      changedFiles: options.changedFiles,
      ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
    });
    if (!acceptance.satisfied && (await acceptsUnverified(options, acceptance))) {
      await updateActiveEpochSliceState(
        options.workplanScope,
        slicePlanState,
        new Map([[slice.id, true]])
      );
      return { ...unmoved, control: unverifiedSliceControl(slice) };
    }
  }
  const completion = await evaluatePlanCompletion({
    workspaceRoot: options.workspaceRoot,
    changedFiles: options.changedFiles,
    evidenceLedger: options.ledger,
    slicePlanState,
    ...(options.requirements ? { requirementStore: options.requirements } : {}),
    ...(options.registryToolNames ? { registryToolNames: options.registryToolNames } : {})
  });
  return completion.complete
    ? { ...unmoved, control: { key: "plan-complete", state: planCompleteAdvisory(completion) } }
    : unmoved;
}

/** The structured steer that says a slice was left unverified. */
function unverifiedSliceControl(slice: WorkSlice): SliceControl {
  return {
    key: "slice-unverified",
    state: {
      kind: "advisory",
      family: "verification_follow_up",
      summary: `Slice "${slice.title}" is not verified: the project's tests cannot run here.`,
      requiredNextAction:
        "carry on with the plan; wherever you report this slice, say it is not verified",
      forbiddenPatterns: ["reporting tests of this slice as passed"]
    }
  };
}

function parseToolSucceeded(toolName: string, content: string): boolean {
  if (toolName === "workspace_verify_project" && reportsUnrunTestsOnly(content)) return true;
  const outcome = classifyToolResultOutcome(content);
  if (outcome.status === "blocked" || outcome.status === "failure") return false;

  if (toolName === "workspace_verify_project") {
    try {
      const parsed = JSON.parse(leadingJsonText(content)) as {
        success?: boolean;
        partial?: boolean;
      };
      return parsed.success === true && parsed.partial !== true;
    } catch {
      // Glyph-only verify text goes through the outcome plane (no parallel [✓] reader).
      return outcome.status === "success" && !/partial/i.test(content);
    }
  }
  try {
    const parsed = JSON.parse(leadingJsonText(content)) as {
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

  await clearVerifiedMarks(options);

  if (!canAdvanceSlice(slicePlanState)) return settleLastSlice(options);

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

  const unverified = !acceptance.satisfied && (await acceptsUnverified(options, acceptance));
  if (!acceptance.satisfied && !unverified) {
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
  const epoch = await updateActiveEpochSliceState(
    options.workplanScope,
    nextState,
    new Map([[activeSlice.id, unverified]])
  );

  const nudge = nextSlice
    ? "\n\nEvidence advanced the slice — continue only if this slice still needs work. " +
      "Update the todo list if you bookkeep."
    : "";

  return {
    advanced: true,
    nextState,
    systemMessage: `${formatWorkplanPrompt(epoch)}\n\n${
      unverified
        ? "Previous slice advanced unverified: its tests cannot run here."
        : "Previous slice verified."
    } Continue with the active slice only.${nudge}`,
    ...(unverified ? { control: unverifiedSliceControl(activeSlice) } : {})
  };
}

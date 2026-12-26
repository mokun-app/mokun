import type { RunGoal } from "../run-goal-policy.js";
import type { UserActClass } from "../../../contracts/task-shape.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";

/**
 * RecoveryMode state builders — kept separate from types/message rendering so
 * `recovery-mode.ts` stays under the AGENTS.md size trigger.
 */

function exploreOccasionSummary(
  exploreOnlyTurns: number,
  lane: "read" | "answer" | "edit"
): string {
  if (lane === "read") {
    return `You spent ${exploreOnlyTurns} consecutive turns reading without acting.`;
  }
  if (lane === "answer") {
    return `You spent ${exploreOnlyTurns} consecutive turns reading/searching without delivering the answer.`;
  }
  return `You spent ${exploreOnlyTurns} consecutive turns reading/searching without editing.`;
}

/**
 * Explore-stall recovery. The exit is always an action lane (answer or write):
 * a high-rung locate grant is owned by
 * `discovery-craft-policy.ts`, not by the explore budget.
 */
export function buildExploreRecoveryMode(
  exploreOnlyTurns: number,
  goal: RunGoal = "change",
  actClass?: UserActClass
): RecoveryModeState {
  if (goal === "change" && actClass === "bug_report") {
    // A bug hunt that keeps re-reading has no cause yet: demanding an edit
    // would push a guess into the code. The move is to test a hypothesis.
    return {
      kind: "explore_exhausted",
      summary: `You spent ${exploreOnlyTurns} consecutive turns re-reading what you already read, without finding the cause.`,
      requiredNextAction: "switch_tool_or_strategy",
      exitCondition:
        "state your best hypothesis for the cause, then test it: run the failing case or a targeted check, or make the edit it implies",
      forbiddenPatterns: [
        "another read of files you already read",
        "an edit that no stated cause explains"
      ],
      suggestedTools: ["shell_exec"],
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.exploreOnlyTurns
    };
  }
  if (goal === "investigate") {
    return {
      kind: "explore_exhausted",
      summary: exploreOccasionSummary(exploreOnlyTurns, "answer"),
      requiredNextAction: "answer_from_reasoning",
      exitCondition:
        "deliver the user-facing findings list / answer from what you already observed",
      forbiddenPatterns: [
        "listing possible defects without checking them",
        "open-ended read / search / list loops",
        "re-spelling the same read as shell cat/head/tail",
        "editing files the user did not ask to change"
      ],
      allowedToolFamilies: ["final answer"],
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.exploreOnlyTurns
    };
  }
  return {
    kind: "explore_exhausted",
    summary: exploreOccasionSummary(exploreOnlyTurns, "edit"),
    requiredNextAction: "write_known_path",
    exitCondition: "the next turn edits a known path",
    forbiddenPatterns: [
      "listing possible defects without checking them",
      "open-ended read / search / list loops",
      "re-spelling the same read as shell cat/head/tail"
    ],
    allowedToolFamilies: ["workspace write"],
    suggestedTools: ["workspace_create", "workspace_replace", "workspace_append"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.exploreOnlyTurns
  };
}

const STALL_KINDS = new Set<RecoveryModeState["kind"]>([
  "explore_exhausted",
  "discovery_craft",
  "tool_cycle",
  "text_only_plan"
]);

const OBLIGATION_KINDS = new Set<RecoveryModeState["kind"]>([
  "write_recovery",
  "precision_edit",
  "open_work",
  "deliverable_fidelity",
  "verify_thrash"
]);

/** A browse or stall mode must not replace an open repair, write, or deliverable. */
export function obligationStandsAgainstStall(
  active: RecoveryModeState | null | undefined,
  incoming: RecoveryModeState
): boolean {
  if (!active || incoming.kind === active.kind) return false;
  return OBLIGATION_KINDS.has(active.kind) && STALL_KINDS.has(incoming.kind);
}

export function verificationBlockedStands(
  active: RecoveryModeState | null | undefined,
  incoming: RecoveryModeState
): boolean {
  if (active?.kind !== "verification_blocked") return false;
  return incoming.kind !== "verification_blocked";
}

/**
 * Browse stall with no locate exit. Every field is the write, not a locate
 * mode with only the next-action swapped.
 */
export function browseStallWriteMode(base: RecoveryModeState): RecoveryModeState {
  return {
    kind: base.kind,
    summary: "Browse stalled with no locate tool to call. The next move is a workspace edit.",
    requiredNextAction: "write_known_path",
    exitCondition: "a workspace file is changed via a workspace write tool",
    forbiddenPatterns: [
      "another ls, glob, or search round instead of writing",
      ...(base.forbiddenPatterns ?? [])
    ],
    allowedToolFamilies: ["workspace write"],
    suggestedTools: ["workspace_create", "workspace_replace", "workspace_append"],
    ...(base.subjectPaths && base.subjectPaths.length > 0
      ? { subjectPaths: base.subjectPaths }
      : {}),
    ...(base.evidenceScope ? { evidenceScope: base.evidenceScope } : {})
  };
}

export {
  buildChatContinuationRecoveryMode,
  buildTextOnlyPlanRecoveryMode
} from "./recovery-mode-answer-builders.js";

export function buildFailureRecoveryMode(
  summary: string,
  options?: { subjectPaths?: string[]; evidenceScope?: string; forbiddenPatterns?: string[] }
): RecoveryModeState {
  return {
    kind: "failure_recovery",
    summary,
    requiredNextAction: "change_strategy_after_failures",
    exitCondition: "the next turn uses a materially different tool or argument strategy",
    forbiddenPatterns: options?.forbiddenPatterns ?? ["retrying the same failing arguments"],
    allowedToolFamilies: ["fresh grounding read", "repair edit"],
    ...(options?.subjectPaths && options.subjectPaths.length > 0
      ? { subjectPaths: options.subjectPaths }
      : {}),
    evidenceScope: options?.evidenceScope ?? RECOVERY_EVIDENCE_SCOPE.repeatedToolFailures
  };
}

/**
 * Writes that undid each other with nothing run in between: a cycle of edits,
 * not a failure — the voice must not claim that anything failed.
 */
export function buildWriteChurnRecoveryMode(
  summary: string,
  subjectPaths: string[],
  evidenceScope: string
): RecoveryModeState {
  return {
    kind: "tool_cycle",
    summary,
    requiredNextAction: "switch_tool_or_strategy",
    exitCondition: "the next turn tries a different change or runs the code to learn something",
    forbiddenPatterns: [
      "re-applying a change you already reverted",
      "another variation of the same fix on the same file"
    ],
    allowedToolFamilies: ["test or build run", "fresh grounding read", "different edit"],
    ...(subjectPaths.length > 0 ? { subjectPaths } : {}),
    cycleSignatures: [],
    evidenceScope
  };
}

export function buildToolCycleRecoveryMode(
  summary: string,
  tools: string[],
  canFinish: boolean,
  /** Exact call signatures of the cycle; defaults to the bare tool names. */
  cycleSignatures: readonly string[] = tools
): RecoveryModeState {
  return {
    kind: "tool_cycle",
    summary,
    requiredNextAction: canFinish ? "switch_tool_or_strategy" : "write_known_path",
    exitCondition: canFinish
      ? "the next turn uses a different tool or strategy"
      : "the next turn writes a workspace file instead of repeating the same tool",
    forbiddenPatterns: tools.map((tool) => `${tool} with the same arguments`),
    allowedToolFamilies: canFinish ? ["different tool family"] : ["workspace write"],
    cycleSignatures: [...new Set(cycleSignatures)],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.repeatedToolCycle
  };
}

/**
 * Read-only research loops after recovery already fired: forbid repeating the
 * same fetch/search family and require answering from evidence in context.
 */
export function buildNoMutateToolCycleRecoveryMode(
  summary: string,
  tools: string[]
): RecoveryModeState {
  const uniqueTools = [...new Set(tools.filter(Boolean))];
  return {
    kind: "tool_cycle",
    summary,
    requiredNextAction: "answer_from_reasoning",
    exitCondition:
      "the next turn delivers the final answer using research already fetched — no further read-only tool rounds",
    forbiddenPatterns: [
      ...uniqueTools.map((tool) => `calling ${tool} again`),
      "another research-only round with the same URLs"
    ],
    allowedToolFamilies: ["final answer"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.repeatedToolCycle
  };
}

export function buildOpenWorkRecoveryMode(
  openWork: string[],
  options: {
    reconciliationAvailable?: boolean;
    missingChecks?: string[];
    /** A verify-kind todo is open: Mokun runs that check, the model only settles the todo. */
    verifyTodosOpen?: boolean;
  } = {}
): RecoveryModeState {
  const reconciliationAvailable = options.reconciliationAvailable === true;
  const verifyOpen = options.verifyTodosOpen === true && !reconciliationAvailable;
  const missingChecks = options.missingChecks ?? [];
  const lacksCheck = missingChecks.length > 0;
  const remaining = `${openWork.length} remaining item${openWork.length === 1 ? "" : "s"}`;
  const checks = missingChecks.join(", ");
  return {
    kind: "open_work",
    summary: reconciliationAvailable
      ? `The active slice's machine checks pass, but the workplan still lists ${openWork.length} open item${openWork.length === 1 ? "" : "s"}. The harness cannot infer whether later feature intent is implemented.`
      : verifyOpen
        ? `Verify todos are still open (${remaining}).`
        : lacksCheck
          ? `Implementation work is still open (${remaining}), and the active slice has no passing ${checks} yet.`
          : `Implementation work is still open (${remaining}).`,
    requiredNextAction: "continue_open_work",
    exitCondition: reconciliationAvailable
      ? "the existing workplan is truthfully reconciled/replanned for features already present, or missing feature work is implemented and verified"
      : verifyOpen
        ? "Mokun runs the checks at the next milestone — each verify todo is marked completed once the [AUTO VERIFY] report in history shows that check passing, or cancelled when the check does not apply to this change"
        : lacksCheck
          ? `any remaining work is done and ${checks} passes on the current files — the slice counts as done only on that evidence`
          : "each open item is truthfully resolved: done (work saved, Mokun verifies after saves), marked completed or cancelled in the todo list when it needs no write, or left open with the answer saying why",
    forbiddenPatterns: reconciliationAvailable
      ? ["marking future slices complete solely because the active slice's machine checks passed"]
      : lacksCheck
        ? ["claiming completion before the missing check passes"]
        : [
            "claiming completion before the feature work is done",
            "inventing writes for an item that needs none"
          ],
    allowedToolFamilies: lacksCheck
      ? ["task tracking", "workspace write", "targeted verification"]
      : ["task tracking", "workspace write"],
    ...(reconciliationAvailable
      ? { suggestedTools: ["workplan"] }
      : lacksCheck
        ? { suggestedTools: missingChecks }
        : {}),
    // The open items are this mode's arming evidence (`isRecoveryModeEvidenceLive`).
    ...(openWork.length > 0 ? { subjectPaths: openWork.slice(0, 8) } : {}),
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.openImplementationTodos
  };
}

export function buildDeliverableFidelityRecoveryMode(subjects: string[]): RecoveryModeState {
  return {
    kind: "deliverable_fidelity",
    summary: "A requested deliverable was only partially produced.",
    requiredNextAction: "retry_deliverable_tool",
    exitCondition:
      "the dropped items reach the same file, each fixed as its reason says (mode patch/append, a follow-up edit of that file, or a corrected re-run)",
    ...(subjects.length > 0 ? { subjectPaths: subjects } : {}),
    forbiddenPatterns: [
      "claiming completion with a partial deliverable",
      "re-sending the dropped items in the same shape"
    ],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.requestedDeliverables
  };
}

export function buildVerificationBlockedRecoveryMode(
  summary: string,
  options?: {
    subjectPaths?: string[];
    evidenceScope?: string;
    forbiddenPatterns?: string[];
  }
): RecoveryModeState {
  return {
    kind: "verification_blocked",
    summary,
    requiredNextAction: "fix_verification_failures",
    exitCondition:
      "the cited verification blockers are fixed and the next completion attempt passes; " +
      "a blocker only the user can resolve (a credential, a product decision) is asked with " +
      "`request_user_input` instead of re-running the check",
    forbiddenPatterns: options?.forbiddenPatterns ?? [
      "claiming verified completion while checks still fail",
      "re-running the same typecheck/verify without a code change"
    ],
    // No exact-tool prescription: the trigger is a failing
    // check, not a wrong tool class. The repair may be a symbol edit, a new
    // file, or a config change — the families above already bound it.
    allowedToolFamilies: ["repair edit", "targeted verification"],
    ...(options?.subjectPaths && options.subjectPaths.length > 0
      ? { subjectPaths: options.subjectPaths }
      : {}),
    evidenceScope: options?.evidenceScope ?? RECOVERY_EVIDENCE_SCOPE.failingVerificationChecks
  };
}

// Background-task lifecycle recoveries live in their own domain module.
export {
  buildBackgroundWaitRecoveryMode,
  buildPendingBackgroundWorkRecoveryMode
} from "./recovery-mode-background-wait.js";

import type { PreferredEditFormat } from "../edit-guidance.js";
import { editToolsForPath, existingFileRewriteLane, pathKindHasSymbols } from "../edit-guidance.js";
import type { RunGoal } from "./run-goal-policy.js";
import type { UserActClass } from "../task-harness-types.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";
import {
  formatScaffoldBootstrapGuidance,
  type HarnessContextStrictness
} from "../harness-strictness.js";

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

/**
 * The same already-edited path keeps being re-read (the modified-read loop,
 * `tool-call-pre-guards-read-loops.ts`). The exit is the repair edit itself; a
 * failing check that already owns the path keeps `verification_blocked`
 * dominant instead (`resolveModifiedReadAgainstVerification`).
 */
export function buildModifiedReadRecoveryMode(
  paths: string[],
  format: PreferredEditFormat
): RecoveryModeState {
  return {
    kind: "modified_read",
    summary: "You are repeatedly re-reading files that were already edited this session.",
    requiredNextAction: "repair_current_file",
    exitCondition:
      "the subject file is repaired with a workspace edit instead of another read of the same window",
    subjectPaths: [...new Set(paths)],
    forbiddenPatterns: [
      "re-reading the same saved file again",
      "shell-dumping the file instead of editing it"
    ],
    allowedToolFamilies: ["repair edit"],
    suggestedTools: [
      format === "whole" ? "workspace_create" : "workspace_replace",
      ...(format === "whole" ? [] : ["workspace_replace_symbol", "workspace_edit_anchored"])
    ].filter(Boolean),
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.alreadyEditedReread
  };
}

/**
 * A failing check already owns these paths. Re-read thrash must not replace
 * that contract with a "move on" exit — `verification_blocked` stays dominant.
 * Empty subject paths mean the failing check is submit-wide.
 */
export function verificationBlockedCoversPaths(
  mode: RecoveryModeState | null | undefined,
  paths: string[]
): boolean {
  if (mode?.kind !== "verification_blocked") return false;
  const subjects = mode.subjectPaths ?? [];
  if (subjects.length === 0) return true;
  const covered = new Set(subjects);
  return paths.some((path) => covered.has(path));
}

const STALL_KINDS = new Set<RecoveryModeState["kind"]>([
  "explore_exhausted",
  "discovery_craft",
  "modified_read",
  "tool_cycle",
  "text_only_plan"
]);

const OBLIGATION_KINDS = new Set<RecoveryModeState["kind"]>([
  "write_recovery",
  "precision_edit",
  "open_work",
  "deliverable_fidelity",
  "verify_thrash",
  "greenfield_bootstrap"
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

/** Mode to serve for a modified-read block, and whether it should be armed. */
export function resolveModifiedReadAgainstVerification(input: {
  active: RecoveryModeState | null | undefined;
  paths: string[];
  format: PreferredEditFormat;
}): { mode: RecoveryModeState; arm: boolean } {
  if (verificationBlockedCoversPaths(input.active, input.paths) && input.active) {
    return { mode: input.active, arm: false };
  }
  return {
    mode: buildModifiedReadRecoveryMode(input.paths, input.format),
    arm: true
  };
}

export function buildPrecisionEditRecoveryMode(
  path: string | undefined,
  format: PreferredEditFormat
): RecoveryModeState {
  const { allowSymbolEdit, suggestedTools } = editToolsForPath(path, format);
  const whole = format === "whole";
  return {
    kind: "precision_edit",
    summary: "A precision edit failed and needs a different recovery path.",
    requiredNextAction: whole
      ? "rewrite_existing_file"
      : allowSymbolEdit
        ? "use_symbol_edit"
        : "repair_current_file",
    exitCondition: whole
      ? "the file is rewritten from bytes in context via workspace_create (overwrite is allowed)"
      : allowSymbolEdit
        ? "the next edit uses a larger unique needle, symbol-level edit, or clean whole-file repair"
        : "the next edit uses a larger unique needle, replace_all for identical copies, or a full-file workspace_replace (old_string = the current content)",
    ...(path ? { subjectPaths: [path] } : {}),
    forbiddenPatterns: ["retrying the identical failing old_string"],
    allowedToolFamilies: ["repair edit"],
    suggestedTools: whole
      ? ["workspace_create", "workspace_append", "workspace_read"]
      : suggestedTools,
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.failedPrecisionEdit
  };
}

/**
 * Consecutive match_miss replace thrash. A steer, never a block: the exit is the
 * diagnostic bytes, a needle copied from a fresh read, a symbol edit, or a
 * full-file replace on the existing path (never create-on-existing).
 */
export function buildMatchMissStreakRecoveryMode(
  path: string | undefined,
  options?: { hasSuggestedOldString?: boolean }
): RecoveryModeState {
  const hasSuggested = options?.hasSuggestedOldString === true;
  const allowSymbol = pathKindHasSymbols(path);
  return {
    kind: "precision_edit",
    summary: path
      ? `\`workspace_replace\` keeps missing on \`${path}\`; the needle does not match the file's bytes.`
      : "`workspace_replace` keeps missing; the needle does not match the file's bytes.",
    requiredNextAction: hasSuggested
      ? "repair_current_file"
      : allowSymbol
        ? "use_symbol_edit"
        : "rewrite_existing_file",
    exitCondition: hasSuggested
      ? "the next replace pastes suggested_old_string / preview bytes verbatim, or a needle copied from a fresh read"
      : allowSymbol
        ? "the next edit uses workspace_replace_symbol or a replace whose old_string is copied from a fresh read"
        : `the file is fixed in place — ${existingFileRewriteLane("replace")}`,
    ...(path ? { subjectPaths: [path] } : {}),
    forbiddenPatterns: ["retrying workspace_replace with an invented or near-duplicate old_string"],
    allowedToolFamilies: ["repair edit"],
    suggestedTools: hasSuggested
      ? allowSymbol
        ? ["workspace_replace", "workspace_replace_symbol", "workspace_read"]
        : ["workspace_replace", "workspace_read"]
      : allowSymbol
        ? ["workspace_replace_symbol", "workspace_read", "workspace_replace"]
        : ["workspace_read", "workspace_replace"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.matchMissStreak
  };
}

export function buildWriteRecoveryMode(
  path: string | undefined,
  format: PreferredEditFormat = "replace"
): RecoveryModeState {
  return {
    kind: "write_recovery",
    summary:
      "A guarded write is recovered by reading the current file, then re-applying the edit or deciding it is not needed.",
    requiredNextAction: "complete_write_recovery",
    exitCondition:
      "the current file was read, then the edit re-applied or judged unnecessary — a targeted read of the exact region is fine; do not full re-read bytes already in context",
    ...(path ? { subjectPaths: [path] } : {}),
    forbiddenPatterns: [
      "browser QA before write recovery",
      "full re-read of a path whose bytes are already in context"
    ],
    allowedToolFamilies: ["workspace read", "repair edit"],
    // The edit lane the model's profile teaches: a whole-file model is told
    // never to use exact replace, so its recovery must not suggest it.
    suggestedTools:
      format === "whole"
        ? ["workspace_read", "workspace_create", "workspace_append"]
        : [
            "workspace_read",
            "workspace_replace",
            "workspace_replace_symbol",
            "workspace_edit_anchored"
          ],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.guardedWriteRecovery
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

export function buildProviderRetryRecoveryMode(summary: string): RecoveryModeState {
  return {
    kind: "provider_retry",
    summary,
    requiredNextAction: "resume_after_compaction",
    // Shared by causes that compacted nothing (template, image, inspection
    // rejections): the summary names the cause, the exit only the move.
    exitCondition: "the next turn resumes from current workspace state without broad re-reading",
    forbiddenPatterns: [
      "abandoning progress because of the previous provider rejection",
      "broad re-reading because of the previous provider rejection"
    ],
    allowedToolFamilies: ["targeted read", "active repair step"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.currentWorkspaceState
  };
}

/**
 * Mid-stream disconnect / stall after tokens were already delivered.
 * Distinct from `stream_retry` (malformed output) and compaction `provider_retry`.
 */
export function buildTransportRetryRecoveryMode(summary: string): RecoveryModeState {
  return {
    kind: "transport_retry",
    summary: summary.trim() || "The provider stream dropped mid-generation after partial output.",
    requiredNextAction: "resume_after_transport",
    exitCondition:
      "the next turn completes a fresh provider request without relying on the discarded partial stream",
    forbiddenPatterns: [
      "assuming the previous partial stream was written to the workspace",
      "re-emitting the same oversized single-shot write that may have caused the stall"
    ],
    allowedToolFamilies: ["incremental write", "targeted read", "active repair step"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.workspaceAfterDiscard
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

export function buildStreamRetryRecoveryMode(
  summary: string,
  options?: { forbiddenPatterns?: string[]; answerAllowed?: boolean }
): RecoveryModeState {
  // A chat continuation is not a tool retry: when the turn's shape (not a tool
  // call) was malformed, a visible answer is an equally valid exit.
  if (options?.answerAllowed) {
    return {
      kind: "stream_retry",
      summary,
      requiredNextAction: "answer_from_reasoning",
      exitCondition: "the next turn is a visible answer or one valid tool call",
      forbiddenPatterns: options.forbiddenPatterns ?? ["repeating the same output"],
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.malformedStream
    };
  }
  return {
    kind: "stream_retry",
    summary,
    requiredNextAction: "retry_tool_with_valid_json",
    exitCondition: "the next retry emits one valid tool call",
    // The default names the usual cause; callers whose cause is different say
    // so rather than shipping a forbidden pattern that does not apply to them.
    forbiddenPatterns: options?.forbiddenPatterns ?? ["retrying the same malformed output shape"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.malformedStream
  };
}

/** The stream guard cut a response that restated itself: the retry takes a different step. */
export function buildRepetitionRetryRecoveryMode(options: {
  answerAllowed: boolean;
}): RecoveryModeState {
  return {
    kind: "stream_retry",
    summary: "Your last response repeated.",
    requiredNextAction: "switch_tool_or_strategy",
    exitCondition: options.answerAllowed
      ? "the next turn takes a different next step, a tool call or the final answer, instead of restating the repeated passage"
      : "the next turn takes a different next step, a tool call, instead of restating the repeated passage",
    forbiddenPatterns: ["restating the passage that repeated"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.repeatedOutput
  };
}

/** The output limit cut a text answer the user already sees: the retry writes only what follows it. */
export function buildCutAnswerRecoveryMode(options: {
  toolCallAllowed: boolean;
}): RecoveryModeState {
  return {
    kind: "stream_retry",
    summary:
      "Your last message was cut off at the output limit. The user already sees it as written.",
    requiredNextAction: "answer_from_reasoning",
    exitCondition: options.toolCallAllowed
      ? "the next turn continues the text from the point where it stopped, or makes the tool call it was leading up to"
      : "the next turn continues the text from the point where it stopped",
    forbiddenPatterns: [
      "repeating, restating or summarizing the text already written",
      "starting the answer over"
    ],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.cutAnswer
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

/**
 * Greenfield work before scaffold establishment. No stack subject: the harness
 * does not choose the product — the model picks the stack from the brief, and
 * the catalog tool is an optional fast path, never a stack veto. The exit is
 * scaffold evidence by ANY legal path; `LoopTurnContext` resolves the mode the
 * moment `scaffoldEstablished` flips (evidence-gated liveness).
 */
export function buildGreenfieldBootstrapRecoveryMode(
  strictness?: Pick<HarnessContextStrictness, "bootstrapRecovery">
): RecoveryModeState {
  const guidance = formatScaffoldBootstrapGuidance(strictness ?? { bootstrapRecovery: "steer" });
  return {
    kind: "greenfield_bootstrap",
    summary: `This folder holds no project yet: no manifest, nothing installed. ${guidance}`,
    requiredNextAction: "execute_required_tool",
    exitCondition:
      "a project manifest exists and a toolchain install succeeded (or `workspace_bootstrap_stack` succeeded)",
    forbiddenPatterns: ["repeated hand-edits to the same manifest without installing"],
    allowedToolFamilies: [
      "stack bootstrap",
      "workspace write",
      "toolchain install",
      "planning",
      "spec read"
    ],
    suggestedTools: ["workspace_bootstrap_stack", "workspace_read", "workplan"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.unbootstrappedGreenfield
  };
}

// Background-task lifecycle recoveries live in their own domain module.
export {
  buildBackgroundWaitRecoveryMode,
  buildPendingBackgroundWorkRecoveryMode
} from "./recovery-mode-background-wait.js";

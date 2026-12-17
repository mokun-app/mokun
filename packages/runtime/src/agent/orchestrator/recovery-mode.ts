import type { SteeringVerbosity } from "../../models/model-runtime-profile.js";
import {
  NEXT_ACTION_IMPERATIVES,
  renderRecoveryModeMessage,
  recoveryModeVoice,
  resolveSteeringForServingClass,
  type PolicyRefusal
} from "../steering-render.js";
import type { ServingClass } from "../task-harness-types.js";
import { isMatchingRecoveryPath } from "./anchor-recovery-policy.js";

export type RecoveryModeKind =
  | "explore_exhausted"
  | "discovery_craft"
  | "modified_read"
  | "tool_cycle"
  | "stream_retry"
  | "chat_continuation"
  | "precision_edit"
  | "write_recovery"
  | "text_only_plan"
  | "failure_recovery"
  | "provider_retry"
  | "transport_retry"
  | "open_work"
  | "deliverable_fidelity"
  | "verification_blocked"
  | "verify_thrash"
  | "greenfield_bootstrap"
  | "background_wait";

export type RecoveryNextAction =
  | "write_known_path"
  | "repair_current_file"
  | "use_symbol_edit"
  | "retry_tool_with_valid_json"
  | "answer_from_reasoning"
  | "switch_tool_or_strategy"
  | "use_high_rung_discovery"
  | "finish_with_done"
  | "complete_write_recovery"
  | "execute_required_tool"
  /** Reproduce via browser verify (console/asserts); screenshots optional. */
  | "change_strategy_after_failures"
  | "resume_after_compaction"
  | "resume_after_transport"
  | "continue_open_work"
  | "retry_deliverable_tool"
  | "fix_verification_failures"
  | "wait_on_background_task"
  /** Whole-file-forced rewrite of an existing path (overwrite is allowed). */
  | "rewrite_existing_file";

export interface RecoveryModeState {
  kind: RecoveryModeKind;
  summary: string;
  requiredNextAction: RecoveryNextAction;
  exitCondition: string;
  forbiddenPatterns?: string[];
  allowedToolFamilies?: string[];
  suggestedTools?: string[];
  subjectPaths?: string[];
  /**
   * `tool_cycle` exit evidence, never rendered to the model: the signatures
   * (`toolCallSignature`, or a bare tool name when the cycle was a pattern
   * with varying arguments) whose repetition armed the mode. A successful call
   * outside this set breaks the cycle (`recovery-mode-exit.ts`).
   */
  cycleSignatures?: string[];
  /**
   * What the recovery is grounded in (files, failing checks, the active slice).
   * Builder defaults must use `RECOVERY_EVIDENCE_SCOPE` in
   * `recovery-evidence-scope.ts`. Unbounded per-incident lists go through
   * `dynamicEvidenceScope`. There is deliberately no `confidence` field: it was
   * constant `"high"` on every builder — not information, just prefills.
   */
  evidenceScope?: string;
}

/**
 * Successful writes clear most recovery modes — but not the ones a write is
 * incapable of satisfying:
 *
 * - `use_high_rung_discovery`: high-rung recovery intentionally allows writes
 *   while still requiring knowledge / structural / graph before more browse.
 * - `finish_with_done` / `answer_from_reasoning`: the contract is to stop
 *   editing and report. A write is the exact behaviour being ended, so letting
 *   it clear the mode would hand the run straight back to the loop that earned
 *   it — and for investigation runs a write is never the exit.
 *
 * A path-bound repair (`precision_edit`, `write_recovery`) is satisfied only by
 * a write to its own subject; a write elsewhere leaves it armed. Without
 * `writtenPaths` any write counts.
 */
export function shouldClearRecoveryOnSuccessfulWrite(
  mode: RecoveryModeState | null | undefined,
  writtenPaths?: readonly string[]
): boolean {
  if (!mode) return false;
  if (
    writtenPaths &&
    (mode.kind === "precision_edit" || mode.kind === "write_recovery") &&
    mode.subjectPaths &&
    mode.subjectPaths.length > 0 &&
    !mode.subjectPaths.some((subject) =>
      writtenPaths.some((written) => isMatchingRecoveryPath(written, subject))
    )
  ) {
    return false;
  }
  if (mode.requiredNextAction === "use_high_rung_discovery") return false;
  if (mode.requiredNextAction === "answer_from_reasoning") return false;
  // A manifest write alone is not a scaffold: the mode resolves on scaffold
  // evidence (`isRecoveryModeResolvedByEvidence`), whichever legal path made it.
  if (mode.kind === "greenfield_bootstrap") return false;
  // These modes are completion/evidence contracts.  A write can be useful
  // progress, but it cannot by itself prove that the remaining work was
  // completed, that every deliverable unit exists, or that verification now
  // passes.  Their own post-effect/evidence handlers clear them on proof.
  if (
    mode.kind === "open_work" ||
    mode.kind === "deliverable_fidelity" ||
    mode.kind === "verification_blocked"
  ) {
    return false;
  }
  if (mode.kind === "verify_thrash" && mode.requiredNextAction === "finish_with_done") {
    return false;
  }
  if (mode.requiredNextAction === "resume_after_transport") return true;
  return mode.requiredNextAction !== "finish_with_done";
}

/**
 * Transport/stream-shape recoveries are TRANSIENT: they describe how the last
 * generation was malformed (empty, repeated, hallucinated tool, bad JSON, cut
 * write path) or how the provider rejected it — not a task contract. They are
 * superseded by any substantive contract and cleared by the next well-formed
 * turn. Clearing a transient mode only on a successful write would let one
 * empty response silence explore/failure/cycle recovery for the rest of the
 * submit (`active_contract_stands`).
 */
const TRANSIENT_RECOVERY_MODE_KINDS: ReadonlySet<RecoveryModeKind> = new Set<RecoveryModeKind>([
  "stream_retry",
  "provider_retry",
  "transport_retry"
]);

export function isTransientRecoveryMode(kind: RecoveryModeKind): boolean {
  return TRANSIENT_RECOVERY_MODE_KINDS.has(kind);
}

/**
 * Single precedence rule for arming a candidate while another mode is active.
 * - same kind, or no active mode → replace (a refresh of the same contract);
 * - `verification_blocked` candidate → replace (it owns completion evidence);
 * - active mode is transient → replace (a substantive contract supersedes it);
 * - otherwise the active contract stands.
 */
export type RecoveryArmPrecedence =
  | "replace"
  | "active_contract_stands"
  | "verification_blocked_owns_subject";

export function resolveRecoveryArmPrecedence(
  active: RecoveryModeState | null | undefined,
  candidate: RecoveryModeKind
): RecoveryArmPrecedence {
  if (!active || active.kind === candidate) return "replace";
  if (candidate === "verification_blocked") return "replace";
  if (isTransientRecoveryMode(active.kind)) return "replace";
  return active.kind === "verification_blocked"
    ? "verification_blocked_owns_subject"
    : "active_contract_stands";
}

/** `steering` is required: a caller resolves it from the serving class, never a silent default. */
export function buildRecoveryModeMessage(
  state: RecoveryModeState,
  options: { steering: SteeringVerbosity }
): string {
  return renderRecoveryModeMessage(state, options.steering);
}

/** Recovery voice with steering verbosity from the live serving class. */
export function buildRecoveryModeMessageForServing(
  state: RecoveryModeState,
  servingClass: ServingClass
): string {
  return buildRecoveryModeMessage(state, {
    steering: resolveSteeringForServingClass(servingClass)
  });
}

/** Prefer ForServing when serving class is known; fragile-safe fallback otherwise. */
export function buildRecoveryModeMessageResolved(
  state: RecoveryModeState,
  servingClass?: ServingClass
): string {
  return buildRecoveryModeMessageForServing(state, servingClass ?? "local_fragile");
}

export { NEXT_ACTION_IMPERATIVES };

/** True when a steer/recovery note still demands a workspace write. */
export function demandsWorkspaceWrite(text: string): boolean {
  return text.includes(NEXT_ACTION_IMPERATIVES.write_known_path);
}

/**
 * Opt-in mint trace (`MOKUN_DEBUG_RECOVERY=1`) so the next OmniTool-class
 * session is diagnosable without dumping the whole transcript.
 */
export function noteRecoveryModeMint(input: {
  kind: RecoveryModeKind;
  next: RecoveryNextAction;
  actClass?: string;
  servingClass?: string;
  key?: string;
}): void {
  if (!process.env.MOKUN_DEBUG_RECOVERY) return;
  console.info(
    "[recovery-mint]",
    JSON.stringify({
      kind: input.kind,
      next: input.next,
      actClass: input.actClass ?? null,
      servingClass: input.servingClass ?? null,
      ...(input.key ? { key: input.key } : {})
    })
  );
}

/**
 * One-voice refusal for a refused tool call: `[BLOCKED: <mode voice>] <imperative
 * for the mode's requiredNextAction> Exit condition: <mode.exitCondition>.`
 *
 * Everything is rendered from the SAME `RecoveryModeState` the turn will serve,
 * so the refusal the model reads on each refused call and the dominant control
 * arbitrated for the turn are two projections of one contract, and cannot
 * contradict. Subjects are appended from `mode.subjectPaths` so subject-scoped
 * guards keep naming the paths they protect without a second authored copy.
 *
 * Guard call sites MUST pass the mode they are about to serve as the dominant
 * control — never a separately-authored prose family.
 */
export function refusalFromMode(mode: RecoveryModeState): PolicyRefusal {
  const imperative = NEXT_ACTION_IMPERATIVES[mode.requiredNextAction];
  const subjects =
    mode.subjectPaths && mode.subjectPaths.length > 0
      ? ` Subjects: ${mode.subjectPaths.join(", ")}.`
      : "";
  const body = `${imperative} Exit condition: ${mode.exitCondition}.${subjects}`;
  return { code: recoveryModeVoice(mode.kind), body, steer: body };
}

/**
 * Steer projection of the same RecoveryMode. The call *ran*; the model
 * must not read "blocked / disabled / refusing" beside `success:true`.
 *
 * `[STEER] This call ran. From here: <imperative> Exit condition: <mode.exitCondition>.`
 * — same contract as {@link refusalFromMode}, different voice.
 */
export function renderSteerTraceFromMode(mode: RecoveryModeState, _toolName: string): string {
  return `[STEER] This call ran. From here: ${refusalFromMode(mode).body}`;
}

/**
 * Fallback when a steer guard has no RecoveryMode — still never the block copy.
 * `fromHere` is a remedy description, not a refusal paragraph.
 */
export function renderSteerTraceFromRemedy(fromHere: string): string {
  const next = fromHere.trim().replace(/\.+$/, "") || "switch tool or strategy";
  return `[STEER] This call ran. From here: ${next}.`;
}

/**
 * Steer note for a ran call. Prefers a RecoveryMode projection; otherwise the
 * refusal's own steer text; otherwise a remedy. The refusal body is never read:
 * it is written for a call that did not run.
 */
export function renderSteerNote(input: {
  toolName: string;
  /** The refusal's steer-form text (what to do from here), when it declares one. */
  steer?: string;
  mode?: RecoveryModeState;
  remedyDescription?: string;
}): string {
  if (input.mode) return renderSteerTraceFromMode(input.mode, input.toolName);
  const fromHere =
    input.steer?.trim() || input.remedyDescription?.trim() || "switch tool or strategy";
  return renderSteerTraceFromRemedy(fromHere);
}

/**
 * Coarse move-family of a required next action (cross-guard agreement).
 *
 * Guards may only serve a mode whose family belongs to the guard's declared
 * lane, and two general-strategy lanes (write/verify/done/bootstrap) must not
 * co-fire for the same turn subject. This is the machine-checked handle the
 * pre-guard registry test uses; keep it coarse on purpose.
 */
export type MoveFamily =
  | "write"
  | "verify"
  | "done"
  | "locate"
  | "repair"
  | "bootstrap"
  | "wait"
  | "answer";

export function familyOfNextAction(action: RecoveryNextAction): MoveFamily {
  switch (action) {
    case "write_known_path":
      return "write";
    case "switch_tool_or_strategy":
      return "verify";
    case "use_high_rung_discovery":
      return "locate";
    case "answer_from_reasoning":
    case "finish_with_done":
      return "done";
    case "execute_required_tool":
      return "bootstrap";
    case "repair_current_file":
    case "use_symbol_edit":
    case "rewrite_existing_file":
    case "complete_write_recovery":
    case "change_strategy_after_failures":
    case "fix_verification_failures":
      return "repair";
    case "retry_tool_with_valid_json":
    case "retry_deliverable_tool":
      return "repair";
    case "resume_after_compaction":
    case "resume_after_transport":
    case "continue_open_work":
      return "locate";
    case "wait_on_background_task":
      return "wait";
  }
}

export {
  buildExploreRecoveryMode,
  buildModifiedReadRecoveryMode,
  resolveModifiedReadAgainstVerification,
  verificationBlockedCoversPaths,
  verificationBlockedStands,
  obligationStandsAgainstStall,
  browseStallWriteMode,
  buildPrecisionEditRecoveryMode,
  buildMatchMissStreakRecoveryMode,
  buildWriteRecoveryMode,
  buildTextOnlyPlanRecoveryMode,
  buildChatContinuationRecoveryMode,
  buildFailureRecoveryMode,
  buildWriteChurnRecoveryMode,
  buildProviderRetryRecoveryMode,
  buildTransportRetryRecoveryMode,
  buildToolCycleRecoveryMode,
  buildNoMutateToolCycleRecoveryMode,
  buildStreamRetryRecoveryMode,
  buildOpenWorkRecoveryMode,
  buildDeliverableFidelityRecoveryMode,
  buildVerificationBlockedRecoveryMode,
  buildGreenfieldBootstrapRecoveryMode,
  buildBackgroundWaitRecoveryMode,
  buildPendingBackgroundWorkRecoveryMode
} from "./recovery-mode-builders.js";

/**
 * Plain remedy prose for a no-mutate stall, NOT a rendered control.
 *
 * A full `[RECOVERY MODE: no_mutate]` message glued into the *summary* of a
 * `tool_cycle` mode would leave one control carrying two markers and two
 * contradictory required actions ("write_known_path" and
 * "switch_tool_or_strategy"). A diagnosis is evidence; the contract belongs to
 * exactly one enclosing mode.
 */
export const NO_MUTATE_STALL_REMEDY_TEXT =
  "Recent turns only observed or verified without producing a workspace write. " +
  "Write to a known path or conclude with the final answer instead of re-reading to be sure.";

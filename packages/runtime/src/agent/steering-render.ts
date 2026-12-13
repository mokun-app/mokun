/**
 * Single place for steering verbosity on model-facing control text.
 * PolicyEngine, RecoveryMode render, and context-budget nudges all call here
 * so `steering: "minimal"` cannot be bypassed by a parallel shorten helper.
 */

import type { SteeringVerbosity } from "../models/model-runtime-profile.js";
import type { RecoveryNextAction } from "./orchestrator/recovery-mode.js";
import type { GuardVerdict } from "./policy/types.js";
import type { ServingClass } from "./task-harness-types.js";
import { truncate } from "../utils/text-utils.js";
import { renderHarnessAnswer } from "./airlock/outcome-renderer.js";
import {
  latinEquivalentCutIndex,
  latinEquivalentLength,
  splitSentences
} from "../utils/text-segmentation.js";

/**
 * One imperative phrase per next action — the only model-facing form of a
 * `requiredNextAction`; the enum id itself stays telemetry.
 *
 * The RecoveryMode contract, the per-call `[BLOCKED: <code>]` trace and the `[STEER]`
 * trace all render THIS phrase for `mode.requiredNextAction`, so the three
 * projections of one mode cannot disagree. Each phrase names one move family
 * in words the model has seen (tool names on its surface, no house terms).
 */
export const NEXT_ACTION_IMPERATIVES: Readonly<Record<RecoveryNextAction, string>> = {
  write_known_path: "Next: write a workspace file.",
  repair_current_file:
    "Next: edit the file from its current bytes (your last read of it, or suggested_old_string) instead of reading it again.",
  use_symbol_edit: "Next: use workspace_replace_symbol instead.",
  retry_tool_with_valid_json: "Next: retry with one valid tool call.",
  answer_from_reasoning: "Next: give the answer from what you already observed.",
  switch_tool_or_strategy: "Next: switch tool or strategy.",
  use_high_rung_discovery:
    "Next: find the code with one of the suggested search tools instead of listing directories.",
  finish_with_done: "Next: stop tools and give the final Done summary.",
  complete_write_recovery: "Next: finish the interrupted write.",
  execute_required_tool: "Next: make the tool call this step needs instead of describing it.",
  change_strategy_after_failures: "Next: use a materially different approach.",
  resume_after_compaction: "Next: resume from current state without broad re-reading.",
  resume_after_transport: "Next: resume with a fresh provider request.",
  continue_open_work: "Next: continue the previously open work.",
  retry_deliverable_tool: "Next: retry the deliverable-producing tool.",
  fix_verification_failures: "Next: fix the failing verification check.",
  wait_on_background_task: "Next: collect the background task with shell_task action=wait.",
  rewrite_existing_file:
    "Next: fix the existing file in place — replace hunks from a fresh read, or one complete workspace_create for a small file."
};

/**
 * The contract's next-action sentence: the imperative of a known action, the
 * free text of an advisory otherwise. The label stays the one the steering-echo
 * corpus and its calibration pack were measured on.
 */
export function nextActionSentence(action: string): string {
  const imperative = NEXT_ACTION_IMPERATIVES[action as RecoveryNextAction];
  const body = imperative ? imperative.replace(/^Next: /, "").replace(/\.$/, "") : action;
  return `Required next action: ${body}.`;
}

/**
 * What a refusal says, independent of the voice it is told in. Call sites hand
 * this over; {@link renderRefusal} is the only writer of the `[BLOCKED: …]` /
 * `[GUIDANCE: …]` head, so the verdict — not the call site — decides it.
 */
export interface PolicyRefusal {
  /** Stable machine identifier (snake_case): the guard id or a sub-code of it. */
  code: string;
  /** Reason and next step, without a head. */
  body: string;
  /** What to do from here, for a verdict that lets the call run (the steer note); `body` is never reused for it. */
  steer?: string;
  /**
   * The call is answered by the harness itself, not refused for a violation:
   * the block verdict renders it as a `not_run` outcome carrying these fields.
   */
  answer?: { fields?: Record<string, string | number> };
}

export type RefusalVoice = "blocked" | "guidance";

/**
 * `[BLOCKED: <code>] <body>` for a refusal, `[GUIDANCE: <code>] <body>` for a call
 * that ran, `[TOOL OUTCOME] status=not_run …` for a call the harness answered.
 */
export function renderRefusal(voice: RefusalVoice, refusal: PolicyRefusal): string {
  if (voice === "blocked" && refusal.answer) {
    return renderHarnessAnswer({
      status: "not_run",
      code: refusal.code,
      ...(refusal.answer.fields ? { fields: refusal.answer.fields } : {}),
      body: refusal.body.trim()
    });
  }
  const head = voice === "blocked" ? "[BLOCKED: " : "[GUIDANCE: ";
  return `${head}${refusal.code}] ${refusal.body.trim()}`;
}

export function renderBlockedRefusal(refusal: PolicyRefusal): string {
  return renderRefusal("blocked", refusal);
}

/** Verdicts that stop the call speak as a refusal; steer and nudge let it run. */
export function renderRefusalForVerdict(
  kind: GuardVerdict["kind"],
  refusal: PolicyRefusal
): string {
  return renderRefusal(kind === "steer" || kind === "nudge" ? "guidance" : "blocked", refusal);
}

/** Soft cap for a minimal steer / nudge note (chars). */
export const MINIMAL_STEER_CHARS = 160;

/**
 * Evidence share of a minimal recovery note: the command and the first
 * failure lines, while the note stays well inside the ephemeral tail budget
 * beside other controls.
 * @provenance cap
 */
const MINIMAL_EVIDENCE_CHARS = 400;

/** Steering from serving class — matches ModelAdaptivity without a model-id fork. */
export function resolveSteeringForServingClass(
  servingClass: ServingClass = "local_fragile"
): SteeringVerbosity {
  return servingClass === "local_fragile" ? "verbose" : "minimal";
}

/** Structural slice of RecoveryModeState — avoids a cycle with recovery-mode.ts. */
export interface RecoveryModeRenderable {
  kind: string;
  summary: string;
  requiredNextAction: string;
  exitCondition: string;
  forbiddenPatterns?: string[];
  allowedToolFamilies?: string[];
  suggestedTools?: string[];
  subjectPaths?: string[];
  evidenceScope?: string;
}

/**
 * Stable model-facing voices for recovery families. The internal kind remains
 * specific for telemetry and arbitration, while related incidents share one
 * contract in the model-facing prefix/tail.
 */
export function recoveryModeVoice(kind: string): string {
  switch (kind) {
    case "explore_exhausted":
      return "discovery_stall";
    case "modified_read":
    case "read_thrash":
      return "read_stall";
    case "provider_retry":
    case "transport_retry":
      return "provider_retry";
    default:
      return kind;
  }
}

export function formatSteeringGuidance(note: string, steering: SteeringVerbosity): string {
  const trimmed = note.trim();
  if (steering !== "minimal") return trimmed;
  if (latinEquivalentLength(trimmed) <= MINIMAL_STEER_CHARS) return trimmed;
  const firstLine = trimmed.split("\n")[0] ?? trimmed;
  if (latinEquivalentLength(firstLine) <= MINIMAL_STEER_CHARS) return firstLine;
  return `${firstLine.slice(0, latinEquivalentCutIndex(firstLine, MINIMAL_STEER_CHARS - 1))}…`;
}

export interface AdvisorySteerFields {
  summary: string;
  requiredNextAction?: string;
  forbiddenPatterns?: string[];
  exitCondition?: string;
}

/** Render a structured advisory through the verbosity knob. */
export function formatAdvisorySteering(
  advisory: AdvisorySteerFields,
  steering: SteeringVerbosity
): string {
  const next = advisory.requiredNextAction ? nextActionSentence(advisory.requiredNextAction) : "";
  if (steering === "minimal") {
    return formatSteeringGuidance([advisory.summary, next].filter(Boolean).join(" "), "minimal");
  }
  return [
    advisory.summary,
    next,
    advisory.forbiddenPatterns?.length
      ? `Avoid: ${advisory.forbiddenPatterns.map((p) => `\`${p}\``).join(", ")}.`
      : "",
    advisory.exitCondition ? `Exit condition: ${advisory.exitCondition}.` : ""
  ]
    .filter(Boolean)
    .join(" ");
}

function formatSubjectPaths(paths: string[] | undefined): string {
  return paths && paths.length > 0
    ? ` Focus path${paths.length === 1 ? "" : "s"}: ${paths.map((path) => `\`${path}\``).join(", ")}.`
    : "";
}

/**
 * Full RecoveryMode contract (verbose). Keep field order stable — golden tests
 * and arbitration depend on the marker + required/exit pair.
 */
export function renderRecoveryModeVerbose(state: RecoveryModeRenderable): string {
  const suggested =
    state.suggestedTools && state.suggestedTools.length > 0
      ? ` Suggested tools: ${state.suggestedTools.map((tool) => `\`${tool}\``).join(", ")}.`
      : "";
  const blocked =
    state.forbiddenPatterns && state.forbiddenPatterns.length > 0
      ? ` Avoid: ${state.forbiddenPatterns.map((pattern) => `\`${pattern}\``).join(", ")}.`
      : "";
  return (
    `[RECOVERY MODE: ${recoveryModeVoice(state.kind)}] ${state.summary} ` +
    `${nextActionSentence(state.requiredNextAction)} ` +
    `Exit condition: ${state.exitCondition}.` +
    formatSubjectPaths(state.subjectPaths) +
    suggested +
    blocked +
    (state.evidenceScope ? ` Evidence scope: ${state.evidenceScope}.` : "")
  );
}

/**
 * Minimal contract: the cause in one sentence + next action + exit (+ paths).
 * Omits the rest of the summary and the tool lists that capable models parrot
 * into the answer channel — but never what happened: a contract without its
 * cause leaves the model guessing what repeated or failed. When evidence
 * follows (`withCause: false`), that evidence is the cause.
 */
export function renderRecoveryModeMinimal(
  state: RecoveryModeRenderable,
  options: { withCause?: boolean } = {}
): string {
  const cause =
    options.withCause === false ? "" : (splitSentences(state.summary.trim())[0]?.trim() ?? "");
  const boundedCause =
    cause && latinEquivalentLength(cause) > MINIMAL_STEER_CHARS
      ? `${cause.slice(0, latinEquivalentCutIndex(cause, MINIMAL_STEER_CHARS - 1))}…`
      : cause;
  return (
    `[RECOVERY MODE: ${recoveryModeVoice(state.kind)}] ` +
    (boundedCause ? `${boundedCause} ` : "") +
    `${nextActionSentence(state.requiredNextAction)} ` +
    `Exit condition: ${state.exitCondition}.` +
    formatSubjectPaths(state.subjectPaths) +
    (state.evidenceScope ? ` Evidence scope: ${state.evidenceScope}.` : "")
  );
}

export function renderRecoveryModeMessage(
  state: RecoveryModeRenderable,
  steering: SteeringVerbosity
): string {
  return steering === "minimal"
    ? renderRecoveryModeMinimal(state)
    : renderRecoveryModeVerbose(state);
}

export function renderRecoveryModeMessageWithEvidence(
  state: RecoveryModeRenderable,
  evidence: string | undefined,
  steering: SteeringVerbosity
): string {
  if (!evidence?.trim()) return renderRecoveryModeMessage(state, steering);
  const message =
    steering === "minimal"
      ? renderRecoveryModeMinimal(state, { withCause: false })
      : renderRecoveryModeVerbose(state);
  // Minimal steering keeps a bounded head of the evidence, not its first line:
  // cut to the command alone (`$ swift test`), a failing check leaves the
  // model guessing what failed.
  const shown =
    steering === "minimal" ? truncate(evidence.trim(), MINIMAL_EVIDENCE_CHARS, "…") : evidence;
  return `${message}\nEvidence: ${shown}`;
}

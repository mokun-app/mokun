/**
 * Harness strictness owner — one plane for serving-class adaptation.
 *
 * Greenfield debias, guard-registry enforcement, recovery-mode arming, and budget
 * thresholds all resolve here instead of per-plane `if (model.includes(...))` forks.
 */

import type { GuardDefinition, GuardTier } from "./policy/types.js";
import { getGuardDefinition } from "./policy/guard-registry.js";
import type { ServingClass, UserActClass, WorkspaceOccupancy } from "./task-harness-types.js";
import type { RunGoal } from "./orchestrator/run-goal-policy.js";
import type { RecoveryModeKind } from "./orchestrator/recovery-mode.js";
import { RECOVERY_MODE_CLASSIFICATION } from "./harness-strictness-recovery-modes.js";
import type { EvidenceRequirementTier } from "./harness-check-plan.js";

export type StrictnessClass = "universal" | "evidence_gated" | "fragile_baseline";

export type StrictnessDomain = "guard" | "recovery" | "budget" | "greenfield";

/** What a plane should do after strictness resolution. */
export type EffectiveStrictness = "enforce" | "steer" | "off";

export type HarnessBudgetKind =
  | "explore_only"
  | "modified_read_loop"
  | "write_churn"
  | "failing_batches"
  | "failing_batches_total";

export interface GuardEvidenceContext {
  greenfieldMode?: boolean;
  stackBootstrapped?: boolean;
  scaffoldEstablished?: boolean;
  occupancy?: WorkspaceOccupancy;
  /** Per-call fact supplied by the detector that owns the evidence. */
  existingTarget?: boolean;
}

export interface ResolveEffectiveStrictnessInput {
  domain: StrictnessDomain;
  strictnessClass: StrictnessClass;
  servingClass: ServingClass;
  evidenceLive?: boolean;
  /** Repeat steer emissions for the steer ladder (local serving classes only). */
  steerEmissions?: number;
}

const FRAGILE_STEER_ESCALATION_THRESHOLD = 2;

/** Evidence keys for `evidence_gated` guards — one resolver, not per-guard forks. */
export function isGuardEvidenceLive(
  guardId: string,
  evidence: GuardEvidenceContext | undefined
): boolean {
  switch (guardId) {
    case "greenfield_bootstrap":
      return (
        evidence?.greenfieldMode === true &&
        evidence?.scaffoldEstablished !== true &&
        evidence?.occupancy !== "existing"
      );
    case "workspace_create_existing":
      return evidence?.existingTarget === true;
    default:
      return true;
  }
}

/**
 * Recovery-mode evidence gate owned by the same strictness plane as guard
 * evidence.  Modes that represent completion/verification claims may only be
 * armed when their builder supplied a concrete scope; fragile-only/advisory
 * modes intentionally remain fail-open.
 */
export function isRecoveryModeEvidenceLive(
  mode: Pick<
    import("./orchestrator/recovery-mode.js").RecoveryModeState,
    "kind" | "summary" | "evidenceScope" | "subjectPaths" | "requiredNextAction"
  >,
  context: Pick<GuardEvidenceContext, "greenfieldMode" | "scaffoldEstablished" | "occupancy"> & {
    actClass?: UserActClass;
  }
): boolean {
  switch (mode.kind) {
    case "greenfield_bootstrap":
      return isGuardEvidenceLive("greenfield_bootstrap", context);
    case "open_work":
      return Boolean(mode.evidenceScope?.trim()) && (mode.subjectPaths?.length ?? 0) > 0;
    case "deliverable_fidelity":
      return Boolean(mode.evidenceScope?.trim()) && (mode.subjectPaths?.length ?? 0) > 0;
    case "verification_blocked":
      return Boolean(mode.summary.trim()) && Boolean(mode.evidenceScope?.trim());
    case "discovery_craft":
      return Boolean(mode.summary.trim()) && Boolean(mode.evidenceScope?.trim());
    case "verify_thrash":
      return Boolean(mode.summary.trim()) && Boolean(mode.evidenceScope?.trim());
    default:
      return true;
  }
}

/**
 * General strictness resolver ({@link resolveEffectiveGreenfieldStrictness} lives
 * here too, not in a twin module).
 */
export function resolveEffectiveStrictness(
  input: ResolveEffectiveStrictnessInput
): EffectiveStrictness {
  if (input.strictnessClass === "universal") {
    return "enforce";
  }
  if (input.strictnessClass === "evidence_gated") {
    return input.evidenceLive === true ? "enforce" : "off";
  }
  // fragile_baseline — steer-first for local serving; escalate on repeat steers.
  if (input.servingClass === "local_fragile") {
    const escalated = (input.steerEmissions ?? 0) >= FRAGILE_STEER_ESCALATION_THRESHOLD;
    return escalated ? "enforce" : "steer";
  }
  // Capable and hosted models never run model-weakness heuristics
  //: safety, evidence and budgets stay; steering the
  // model's exploration or wording is a fragile-local contract.
  return "off";
}

/**
 * Detectors that read the model's own text or police its exploration (defect
 * catalogs, ungrounded-claim advisories, explore thinking advice) arm only for
 * fragile local models.
 */
export function armsModelTextHeuristics(servingClass?: ServingClass): boolean {
  return (servingClass ?? "local_fragile") === "local_fragile";
}

/**
 * A one-shot structured utility reply (JSON the harness parses) is constrained
 * by a grammar on a self-hosted stack, which enforces `response_format` while
 * decoding; a hosted endpoint gets the schema in the brief and a lenient parse,
 * because its wire support for `response_format` varies by vendor.
 */
export function structuredReplyUsesGrammar(servingClass?: ServingClass): boolean {
  return (servingClass ?? "local_fragile") !== "hosted";
}

/**
 * Thinking-only turns (reasoning, no text, no tool call): fragile local models
 * recover after many nudges; a capable model that does this a few times in a
 * row is stuck, not slow.
 */
export function resolveReasoningOnlyRetryLimits(servingClass?: ServingClass): {
  window: number;
  ceiling: number;
} {
  return (servingClass ?? "local_fragile") === "local_fragile"
    ? { window: 32, ceiling: 64 }
    : { window: 4, ceiling: 8 };
}

/** The project map remains advisory outside the fragile baseline. */
export function shouldUseAdvisoryProjectMapLayout(servingClass?: ServingClass): boolean {
  return servingClass !== undefined && servingClass !== "local_fragile";
}

/**
 * The design pack's medium skills answer `get_artifact_craft` in a plain chat
 * only on a hosted endpoint. On the design eval set a local model made pages no
 * better with them than with the craft doctrine and took longer, so self-hosted
 * serving keeps the doctrine; the user's switch decides only where this allows.
 */
export function designSkillsServeChat(servingClass?: ServingClass): boolean {
  return servingClass === "hosted";
}

/** Sub-agent parent context is budgeted centrally with the other harness limits. */
export function resolveSubAgentExploreBudgetForServingClass(servingClass: ServingClass): number {
  return servingClass === "local_fragile" ? 3 : 4;
}

/** Greenfield bootstrap strictness — occupancy + bootstrap evidence, not model id. */
export function resolveEffectiveGreenfieldStrictness(input: {
  servingClass: ServingClass;
  greenfieldMode: boolean;
  stackBootstrapped: boolean;
  scaffoldEstablished?: boolean;
  occupancy: WorkspaceOccupancy;
}): EffectiveStrictness {
  return resolveEffectiveStrictness({
    domain: "greenfield",
    strictnessClass: "evidence_gated",
    servingClass: input.servingClass,
    evidenceLive: isGuardEvidenceLive("greenfield_bootstrap", {
      greenfieldMode: input.greenfieldMode,
      stackBootstrapped: input.stackBootstrapped,
      ...(input.scaffoldEstablished !== undefined
        ? { scaffoldEstablished: input.scaffoldEstablished }
        : {}),
      occupancy: input.occupancy
    })
  });
}

export interface ResolveEffectiveGuardTierInput {
  definition: GuardDefinition;
  servingClass: ServingClass;
  evidence?: GuardEvidenceContext;
  steerEmissions?: number;
  strictnessOverride?: import("./policy/types.js").StrictnessClass;
}

const BLOCKING_TIERS: ReadonlySet<GuardTier> = new Set([
  "recoverable_block",
  "await_authorization",
  "deny"
]);

/**
 * Map configured guard tier → tier after strictness.
 * Returns `null` when the guard should not fire at all (`off`).
 *
 * Fail direction is declared once, on the registry row: a `failOpen` guard is a
 * heuristic interception, so whatever the serving class or steer history says,
 * it resolves to guidance and never to a block (AGENTS.md "default is act").
 */
export function resolveEffectiveGuardTier(input: ResolveEffectiveGuardTierInput): GuardTier | null {
  const tier = resolveStrictnessGuardTier(input);
  if (tier !== null && input.definition.failOpen === true && BLOCKING_TIERS.has(tier)) {
    return "steer";
  }
  return tier;
}

function resolveStrictnessGuardTier(input: ResolveEffectiveGuardTierInput): GuardTier | null {
  if (input.definition.unregistered) return null;
  const strictness =
    input.strictnessOverride ?? input.definition.strictnessClass ?? "fragile_baseline";
  const evidenceLive = isGuardEvidenceLive(input.definition.id, input.evidence);
  const effective = resolveEffectiveStrictness({
    domain: "guard",
    strictnessClass: strictness,
    servingClass: input.servingClass,
    evidenceLive,
    ...(input.steerEmissions !== undefined ? { steerEmissions: input.steerEmissions } : {})
  });

  if (effective === "off") return null;

  // Escalation enforces the CONFIGURED tier; it never promotes a steer guard to
  // a block. A steer guard carries no remedy, so a promoted block could only
  // demote back to steer as an `unverifiable_remedy` incident.
  const configured = input.definition.tier;
  if (effective === "enforce") return configured;

  // steer path — a recoverable block demotes to steer; the sticky safety tiers stay.
  return configured === "recoverable_block" ? "steer" : configured;
}

const BUDGET_BASE: Record<HarnessBudgetKind, { change: number; investigate: number }> = {
  explore_only: { change: 5, investigate: 12 },
  modified_read_loop: { change: 3, investigate: 5 },
  write_churn: { change: 1, investigate: 1 },
  failing_batches: { change: 8, investigate: 12 },
  // Absolute cap behind the refunded `failing_batches` window: twice the
  // window, the window:ceiling ratio of `resolveReasoningOnlyRetryLimits` in
  // both serving regimes, so the two stay proportional under every scaling.
  failing_batches_total: { change: 16, investigate: 24 }
};

const BUDGET_SERVING_SCALE: Record<ServingClass, number> = {
  local_fragile: 1,
  local_capable: 1.6,
  hosted: 2
};

/** One threshold table for budget planes. */
export function resolveHarnessBudgetLimit(input: {
  kind: HarnessBudgetKind;
  servingClass?: ServingClass;
  goal?: RunGoal;
  actClass?: UserActClass;
  evidenceTier?: EvidenceRequirementTier;
}): number {
  const servingClass = input.servingClass ?? "local_fragile";
  const goal = input.goal ?? "change";
  const budgetGoal =
    goal === "investigate" || input.actClass === "bug_report" ? "investigate" : "change";
  const base = BUDGET_BASE[input.kind][budgetGoal];
  let limit = Math.max(base, Math.round(base * BUDGET_SERVING_SCALE[servingClass]));
  if (input.actClass === "until_done" || input.actClass === "greenfield_build") {
    limit = Math.round(limit * 1.5);
  }
  if (input.evidenceTier === "major") {
    limit = Math.round(limit * 1.25);
  }
  return limit;
}

export {
  RECOVERY_MODE_CLASSIFICATION,
  type RecoveryModeClassification
} from "./harness-strictness-recovery-modes.js";
/** Classification primitive for {@link LoopTurnContext.armRecoveryMode} — not a production setter. */
export function shouldArmRecoveryMode(kind: RecoveryModeKind, servingClass: ServingClass): boolean {
  const row = RECOVERY_MODE_CLASSIFICATION[kind];
  if (servingClass === "local_fragile") return true;
  return row.armsOnCapable;
}

export function buildGuardEvidenceContext(input: {
  greenfieldMode?: boolean;
  stackBootstrapped?: boolean;
  scaffoldEstablished?: boolean;
  occupancy?: WorkspaceOccupancy;
}): GuardEvidenceContext {
  return {
    ...(input.greenfieldMode !== undefined ? { greenfieldMode: input.greenfieldMode } : {}),
    ...(input.stackBootstrapped !== undefined
      ? { stackBootstrapped: input.stackBootstrapped }
      : {}),
    ...(input.scaffoldEstablished !== undefined
      ? { scaffoldEstablished: input.scaffoldEstablished }
      : {}),
    ...(input.occupancy !== undefined ? { occupancy: input.occupancy } : {})
  };
}

/**
 * Scaffold-plane tier — consumed by per-call guards. The plane is
 * fail-open (guard-registry `greenfield_bootstrap`: hand-written manifests and a
 * toolchain install are a legal scaffold), so a tier only switches it on or off.
 * There is no blocking tier: a `recoverable_block` value once existed and only
 * changed copy, since the registry demotes every block of this guard to steer.
 */
export type HarnessEnforcementTier = "off" | "steer";

/** Submit-start harness strictness knobs (Axes A + B) — compute once, pass as params. */
export interface HarnessContextStrictness {
  /**
   * Scaffold tier: submit-start bootstrap guidance and recovery arming. There
   * is no call-time scaffold guard — hand-written manifests and toolchain
   * installs are ordinary actions, never a recovery trigger.
   */
  bootstrapRecovery: HarnessEnforcementTier;
  /** Force `tool_choice` on first turn when greenfield scaffold is pending. */
  forceToolOnSubmit: boolean;
}

/**
 * Escalation after scaffold thrash evidence from earlier submits: the
 * next submit arms bootstrap recovery at start and forces one tool call on its
 * first turn.
 */
export function applyThrashBumpToStrictness(
  base: HarnessContextStrictness,
  bumpActive: boolean
): HarnessContextStrictness {
  if (!bumpActive) return base;
  return { ...base, bootstrapRecovery: "steer", forceToolOnSubmit: true };
}

/**
 * Ephemeral tail block for submit-start greenfield scaffold (one copy, no
 * recovery duplicate). Stack-free by design: the harness does not choose the
 * product, so no stack id derived from user text is ever named here.
 */
export function formatGreenfieldBootstrapLayerBlock(
  strictness: Pick<HarnessContextStrictness, "bootstrapRecovery">
): string {
  const guidance = formatScaffoldBootstrapGuidance(strictness);
  return [
    "## GREENFIELD SCAFFOLD",
    "This folder holds no project yet: no manifest, nothing installed. Only if this task needs a project scaffold:",
    guidance,
    "Then implement features; Mokun verifies at milestones."
  ].join("\n");
}

/** Strictness-aware bootstrap guidance for spec / project-map layer blocks. */
export function formatScaffoldBootstrapGuidance(
  strictness: Pick<HarnessContextStrictness, "bootstrapRecovery">
): string {
  if (strictness.bootstrapRecovery === "off") {
    return "Write scaffold manifests when needed, then run the toolchain install.";
  }
  return (
    "Prefer `workspace_bootstrap_stack` when the stack is in the catalog; otherwise write " +
    "scaffold manifests yourself, then run the toolchain install."
  );
}

function resolveBootstrapRecoveryTier(input: {
  servingClass: ServingClass;
  occupancy: WorkspaceOccupancy;
}): HarnessEnforcementTier {
  return input.occupancy !== "existing" && input.servingClass !== "hosted" ? "steer" : "off";
}

const OFF_STRICTNESS: HarnessContextStrictness = {
  bootstrapRecovery: "off",
  forceToolOnSubmit: false
};

export function resolveHarnessContextStrictness(input: {
  servingClass: ServingClass;
  actClass: UserActClass;
  greenfield: boolean;
  largeTask: boolean;
  occupancy: WorkspaceOccupancy;
  userMessage?: string;
}): HarnessContextStrictness {
  if (input.occupancy === "existing") {
    return { ...OFF_STRICTNESS };
  }
  // Scaffold *tier* keys off occupancy + serving class, not product nouns /
  // actClass: classification must not size the scaffold plane.
  void input.actClass;
  void input.greenfield;
  void input.largeTask;
  const bootstrapRecovery = resolveBootstrapRecoveryTier({
    servingClass: input.servingClass,
    occupancy: input.occupancy
  });
  const forceToolOnSubmit = false;
  return {
    bootstrapRecovery,
    forceToolOnSubmit
  };
}

/** Guard evidence for sub-agent parity — inherits parent harness snapshot. */
export function buildSubAgentGuardEvidence(input: {
  greenfieldMode: boolean;
  stackBootstrapped: boolean;
  scaffoldEstablished: boolean;
  occupancy?: WorkspaceOccupancy;
}): GuardEvidenceContext {
  return {
    greenfieldMode: input.greenfieldMode,
    stackBootstrapped: input.stackBootstrapped,
    scaffoldEstablished: input.scaffoldEstablished,
    ...(input.occupancy !== undefined ? { occupancy: input.occupancy } : {})
  };
}

/** Steer/nudge guards do not hard-block tool execution. */
export function guardTierBlocksToolExecution(tier: GuardTier | null): boolean {
  if (tier === null) return false;
  return tier === "deny" || tier === "recoverable_block" || tier === "await_authorization";
}

/** Whether a registry guard should hard-block a sub-agent tool call. */
export function resolveSubAgentGuardBlocksExecution(
  guardId: string,
  servingClass: ServingClass,
  evidence: GuardEvidenceContext
): boolean {
  const definition = getGuardDefinition(guardId);
  const tier = resolveEffectiveGuardTier({
    definition,
    servingClass,
    evidence
  });
  return guardTierBlocksToolExecution(tier);
}

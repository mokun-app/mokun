import type { HarnessNote } from "../harness-stop.js";
import {
  defaultTaskHarnessContext,
  type TaskHarnessContext
} from "../greenfield-task-detection.js";
import type { ModelReliabilityTier } from "../../models/model-runtime-profile.js";
import { requiresHighRungDiscovery } from "./discovery-craft-policy.js";
import { createBaselineMemo } from "./phases/done-check-baseline.js";
import {
  buildQualitySessionDelta,
  type QualitySessionDelta
} from "../../tools/workspace-quality-scan.js";
import { createEditRecoveryState, type EditRecoveryState } from "./edit-recovery-policy.js";
import { createQaGateState, type QaGateState } from "../qa-gate.js";
import type { EvidenceRequirementTier } from "../harness-check-plan.js";
import type { VerificationBlockerFingerprint } from "../verification-enablement.js";
import { EvidenceLedger } from "../evidence/evidence-ledger.js";
import type { WorkspaceEvidenceStore } from "../evidence/workspace-evidence-store.js";
import { RequirementStore } from "../evidence/requirement-store.js";
import type { WorkplanScope } from "../workplan/types.js";
import type { LoopSubmitFacts } from "./loop-turn-submit-facts.js";
import type { RunGoal } from "./run-goal-policy.js";
import { ExploreBudgetState } from "./loop-turn-explore-state.js";
import { RunNoteLatches } from "./loop-turn-notes.js";
import { RunOutputState } from "./loop-turn-output-state.js";
import { VerifyRunState } from "./loop-turn-verify-state.js";
import { ScaffoldState } from "./loop-turn-scaffold-state.js";
import { RunSteeringState } from "./loop-turn-steering-state.js";
import { LoopBootstrapRecord } from "./loop-turn-bootstrap-record.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import type { HarnessContextStrictness } from "../harness-strictness.js";
import type { ThrashStrictnessAccumulator } from "../thrash-strictness-accumulator.js";
import { createTurnEfficiencyState, type TurnEfficiencyState } from "./turn-efficiency-advisor.js";
import { createTaskBudgetState, type TaskBudgetState } from "./task-budget.js";
import type { AttachmentEvidenceTarget } from "../attachment-evidence-policy.js";
import type { DesignSelection } from "../../design/design-selection-write-scope.js";
import { LoopTurnFileLedger } from "./loop-turn-file-ledger.js";
import { WorkplanRunState } from "./loop-turn-workplan-state.js";
import {
  decideRecoveryArm,
  isRecoveryModeResolvedByEvidence,
  type ArmRecoveryResult,
  type RecoveryArmEvidence
} from "./loop-turn-recovery-arm.js";
import {
  resolveDoneGateEvidenceTier,
  resolveDoneGateEvidenceTierSync,
  type DoneGateEvidenceTierInput
} from "./loop-turn-evidence-tier.js";
import { bootstrapLoopTurnContext, type LoopTurnBootstrapOptions } from "./loop-turn-bootstrap.js";

export type { ArmRecoveryOutcome, ArmRecoveryResult } from "./loop-turn-recovery-arm.js";

/** Mutable per-run state shared across turns inside `runLoop`. */
export class LoopTurnContext extends LoopTurnFileLedger {
  readonly userMessage: string;
  readonly responseMode: "chat" | "code";
  /** Workspace root of this submit (sync tier derivation reads the dependency delta from it). */
  readonly workspaceRootForTier: string;
  /** Where this submit's conversation keeps its plan. */
  readonly workplanScope: WorkplanScope;
  /**
   * Submit-scoped run snapshot (occupancy, act class, serving class).
   * Interrupt-capable planes read this instead of re-sniffing the user message.
   */
  readonly taskHarness: TaskHarnessContext;
  /** Submit-start strictness — computed once at bootstrap, passed as params. */
  readonly harnessStrictness: HarnessContextStrictness;
  /** Session thrash bump snapshot at submit start. */
  readonly thrashBumpActive: boolean;
  /** Submit-start model identity for policy_decision traces. */
  readonly submitModelId?: string;
  readonly submitReliabilityTier?: ModelReliabilityTier;
  /** Session owner ref — post-effects record thrash signals here. */
  readonly thrashAccumulator: ThrashStrictnessAccumulator | undefined;
  /** Persist successful install back to orchestrator after post-effects. */
  readonly onScaffoldProgress: (() => void) | undefined;
  /** Elements of a page file the request named (a refine of a selection); the write-scope check reads them. */
  readonly designSelections: readonly DesignSelection[];
  /** Canonical normalized attachment facts frozen once for this submit. */
  readonly attachmentEvidenceTargets: readonly AttachmentEvidenceTarget[];
  /** Evidence source of truth, alongside `QaGateState`. */
  readonly evidenceLedger: EvidenceLedger;
  private readonly evidenceStore: WorkspaceEvidenceStore | null;
  private _attachmentEvidencePaths: readonly string[];
  private _attachmentAnalysisPaths: readonly string[];
  private _runGoal: RunGoal;
  private _runGoalOverrideCount = 0;

  constructor(facts: Partial<LoopSubmitFacts> = {}) {
    super();
    this.userMessage = facts.userMessage ?? "";
    this.responseMode = facts.responseMode ?? "code";
    this.workspaceRootForTier = facts.workspaceRootForTier ?? "";
    this.workplanScope = facts.workplanScope ?? { workspaceRoot: "", sessionId: "" };
    this.taskHarness = facts.taskHarness ?? defaultTaskHarnessContext();
    this.harnessStrictness = facts.harnessStrictness ?? {
      bootstrapRecovery: "off",
      forceToolOnSubmit: false
    };
    this.thrashBumpActive = facts.thrashBumpActive ?? false;
    if (facts.submitModelId !== undefined) this.submitModelId = facts.submitModelId;
    if (facts.submitReliabilityTier !== undefined) {
      this.submitReliabilityTier = facts.submitReliabilityTier;
    }
    this.thrashAccumulator = facts.thrashAccumulator;
    this.onScaffoldProgress = facts.onScaffoldProgress;
    this.designSelections = facts.designSelections ?? [];
    this.attachmentEvidenceTargets = facts.attachmentEvidenceTargets ?? [];
    this.evidenceLedger = facts.evidence?.ledger ?? new EvidenceLedger();
    this.evidenceStore = facts.evidence?.store ?? null;
    this._attachmentEvidencePaths = [];
    this._attachmentAnalysisPaths = [];
    this.seedAttachmentPaths(this.attachmentEvidenceTargets);
    this._runGoal = facts.runGoal ?? "change";
  }

  /**
   * Workspace-relative attachment paths the model must inspect this submit
   * (seeded from ATTACHMENT_EVIDENCE). Satisfied when workspace_read or a
   * successful run_analysis hits them.
   */
  get attachmentEvidencePaths(): readonly string[] {
    return this._attachmentEvidencePaths;
  }

  /** Tabular attachment paths that require successful analysis for reports. */
  get attachmentAnalysisPaths(): readonly string[] {
    return this._attachmentAnalysisPaths;
  }

  /** Derive both path lists from the submit's attachment targets. */
  seedAttachmentPaths(targets: readonly AttachmentEvidenceTarget[]): void {
    this._attachmentEvidencePaths = targets.map((target) => target.path);
    this._attachmentAnalysisPaths = targets
      .filter((target) => target.analysisReady === true)
      .map((target) => target.path);
  }

  /**
   * Does this request end in a workspace change or in an answer? Set once at
   * bootstrap; may be overridden once per submit via `request_run_goal`
   * (see `run-goal-policy.ts`). Read by the turn budgets and by every recovery
   * mode that names a next action.
   */
  get runGoal(): RunGoal {
    return this._runGoal;
  }

  /** Successful `request_run_goal` applications this submit (bound = 1). */
  get runGoalOverrideCount(): number {
    return this._runGoalOverrideCount;
  }

  /**
   * One-time notes already delivered: `shell_file_access` (workspace tools beat shell
   * reads/searches), `scratch_area` (lifetime of `.mokun/tmp/` writes), `shell_edit`
   * (fragile-serving note that source edits belong to `workspace_replace`).
   */
  readonly notes = new RunNoteLatches();
  readonly bootstrapRecord = new LoopBootstrapRecord();
  readonly steering = new RunSteeringState();
  /** Notes the harness wrote into this run's answer text; `completeTurn` attaches the ones its text holds. */
  readonly deliveryNotes: HarnessNote[] = [];
  /** Enforced precision-edit recovery (identical-retry block + whole-file force). */
  readonly editRecovery: EditRecoveryState = createEditRecoveryState();
  /** Cross-turn counters for the batching / research-burst advisor. */
  readonly turnEfficiency: TurnEfficiencyState = createTurnEfficiencyState();
  /** Cumulative token cost for this submit (warn/halt soft stop). */
  readonly taskBudget: TaskBudgetState = createTaskBudgetState();
  private _activeRecoveryMode: RecoveryModeState | null = null;

  get activeRecoveryMode(): RecoveryModeState | null {
    return this.resolveActiveRecoveryMode();
  }

  /**
   * Reading the mode is its evidence resolution point: an evidence-gated mode
   * whose arming evidence is gone (e.g. `greenfield_bootstrap` once the scaffold
   * is established by ANY legal path) resolves here, so no exit path has to
   * remember to clear it (`isRecoveryModeResolvedByEvidence`).
   */
  private resolveActiveRecoveryMode(): RecoveryModeState | null {
    const mode = this._activeRecoveryMode;
    if (mode && isRecoveryModeResolvedByEvidence(mode, this.recoveryArmEvidence())) {
      this.clearRecoveryMode();
      return null;
    }
    return mode;
  }

  private recoveryArmEvidence(): RecoveryArmEvidence {
    return {
      greenfieldMode: this.scaffold.greenfieldMode,
      scaffoldEstablished: this.scaffold.scaffoldEstablished,
      occupancy: this.taskHarness.occupancy,
      actClass: this.taskHarness.actClass
    };
  }

  /**
   * The only production write path for recovery state. Consults
   * `RECOVERY_MODE_CLASSIFICATION` / `shouldArmRecoveryMode` so capable/hosted
   * cannot receive sticky fragile crutches.
   */
  armRecoveryMode(mode: RecoveryModeState): ArmRecoveryResult {
    const result = decideRecoveryArm({
      active: this.resolveActiveRecoveryMode(),
      mode,
      servingClass: this.taskHarness.servingClass,
      evidence: this.recoveryArmEvidence()
    });
    if (result.outcome === "armed") this._activeRecoveryMode = mode;
    return result;
  }

  clearRecoveryMode(): void {
    this._activeRecoveryMode = null;
  }

  /**
   * Last blocker fingerprint **per done-gate subject**.
   *
   * The five branches of the completion chain (open work, final auto-verify,
   * strict done, verification catch-up, QA fix messages) have fingerprints that
   * are not comparable: one counts todo texts, the next failed checks, the third
   * blocker sentences. A single shared slot would measure gate CHANGES as
   * progress or regression — three closed todos followed by one failing check
   * would read as "improved" and refund the stalled budget. Per subject, a
   * branch switch is simply `"first"`.
   */
  readonly qaBlockerFingerprints = new Map<string, VerificationBlockerFingerprint>();
  /**
   * Absolute QA/done nudges this submit, **per subject** (includes progress
   * resets).
   *
   * The absolute cap exists to stop "tiny progress forever" inside ONE blocker
   * family. Counted globally it would also count gate switches, so a run that
   * hit each of the five branches once and repaired each one correctly would
   * stand at the ceiling — the next blocker, however small, would end in
   * `stopForQaFailure`.
   */
  readonly qaNudgeAbsoluteCounts = new Map<string, number>();

  readonly plan = new WorkplanRunState();
  readonly qaGateState: QaGateState = createQaGateState();
  readonly requirementStore = new RequirementStore();

  async flushEvidence(): Promise<void> {
    await this.evidenceStore?.save(this.evidenceLedger);
  }
  readonly output = new RunOutputState();
  readonly explore = new ExploreBudgetState();
  readonly verify = new VerifyRunState();
  readonly verificationMilestonesIssued = new Set<number>();
  /** Pre-run baselines of failing whole-project checks, shared by every auto-verify tier. */
  readonly baselineMemo = createBaselineMemo();
  readonly scaffold = new ScaffoldState();

  qualitySessionDelta(): QualitySessionDelta {
    return buildQualitySessionDelta({
      createdPaths: this.sessionCreatedPaths,
      modifiedPaths: this.filesModifiedThisSession.keys(),
      baselineLineCountByPath: this.sessionFileLineCounts(),
      qualityPassRequested: this.taskHarness.qualityPassRequested
    });
  }

  /**
   * Apply a successful `request_run_goal` override. Clears recovery modes that
   * named the previous terminal move so the next turn arms the matching one.
   * Does not reset explore counters — the model already spent those turns.
   */
  applyRunGoalOverride(goal: RunGoal): void {
    if (goal === this.runGoal) return;
    this._runGoal = goal;
    this._runGoalOverrideCount += 1;
    const action = this.activeRecoveryMode?.requiredNextAction;
    if (
      action === "write_known_path" ||
      action === "answer_from_reasoning" ||
      action === "finish_with_done"
    ) {
      this.clearRecoveryMode();
    }
  }

  /**
   * The harness removed context the model could see — clear every counter that
   * would punish getting it back.
   *
   * Compaction and payload retention each tell the model, in
   * their own words, to "re-read files when exact detail is needed". Several
   * independent counters would charge for exactly that: the explore turn
   * budget, the floor/shallow discovery streaks, the per-path modified-read
   * ledger, the spec full-reread block and the per-path `workspace_ls` cap. None
   * of them knows the harness itself caused the state they punish — this method
   * is the shared state that tells them.
   *
   * Paths the run already read or wrote also become `localizedPaths`, so a
   * grounding re-read after the removal counts as localized rather than as
   * blind floor browse.
   */
  noteContextRemoved(): void {
    this.explore.resetStreak();
    this.explore.clearStash();
    this.explore.steerLatches.clear();
    this.steering.resetWaitShapeCommands();
    this.clearReadThrashCounters();
    // A high-rung episode armed before a compaction points at context the
    // harness just deleted.
    if (requiresHighRungDiscovery(this.activeRecoveryMode)) {
      this.clearRecoveryMode();
      this.explore.rearmHighRungAutoLocate();
    }

    const established = new Set([
      ...this.explore.localizedPaths,
      ...this.filesReadThisSession,
      ...this.filesModifiedThisSession.keys()
    ]);
    this.explore.setLocalizedPaths([...established]);
  }

  shouldEnforceFinalQaGate(): boolean {
    return this.resolveDoneGateEvidenceTierSync() !== "none";
  }

  /** Sync tier — conservative without live line counts (trivial never arms). */
  resolveDoneGateEvidenceTierSync(): EvidenceRequirementTier {
    return resolveDoneGateEvidenceTierSync(this.doneGateTierInput(), this.workspaceRootForTier);
  }

  /** Full tier with line counts — use at finalize when proportionality matters. */
  async resolveDoneGateEvidenceTier(workspaceRoot: string): Promise<EvidenceRequirementTier> {
    return resolveDoneGateEvidenceTier(this.doneGateTierInput(), workspaceRoot);
  }

  /** A live view: the tier functions read the plan after their own awaits. */
  private doneGateTierInput(): DoneGateEvidenceTierInput {
    const { plan, scaffold } = this;
    return {
      responseMode: this.responseMode,
      filesModifiedThisSession: this.filesModifiedThisSession,
      sessionFileLineBaseline: this.sessionFileLineBaseline,
      get greenfieldMode() {
        return scaffold.greenfieldMode;
      },
      get slicePlanState() {
        return plan.slicePlanState;
      },
      taskHarness: this.taskHarness
    };
  }

  static bootstrap(options: LoopTurnBootstrapOptions): Promise<LoopTurnContext> {
    return bootstrapLoopTurnContext((facts) => new LoopTurnContext(facts), options);
  }
}

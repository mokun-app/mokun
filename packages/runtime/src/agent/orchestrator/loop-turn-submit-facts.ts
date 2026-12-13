import type { AttachmentEvidenceTarget } from "../attachment-evidence-policy.js";
import type { DesignSelection } from "../../design/design-selection-write-scope.js";
import type { EvidenceLedger } from "../evidence/evidence-ledger.js";
import type { WorkspaceEvidenceStore } from "../evidence/workspace-evidence-store.js";
import type { TaskHarnessContext } from "../greenfield-task-detection.js";
import type { HarnessContextStrictness } from "../harness-strictness.js";
import type { ThrashStrictnessAccumulator } from "../thrash-strictness-accumulator.js";
import type { WorkplanScope } from "../workplan/types.js";
import type { ModelReliabilityTier } from "../../models/model-runtime-profile.js";
import type { RunGoal } from "./run-goal-policy.js";

/**
 * What is fixed for one submit before its first turn. `LoopTurnContext` takes
 * these in its constructor and exposes them read-only; each field is documented
 * there.
 */
export interface LoopSubmitFacts {
  readonly userMessage: string;
  readonly responseMode: "chat" | "code";
  readonly workspaceRootForTier: string;
  readonly workplanScope: WorkplanScope;
  readonly taskHarness: TaskHarnessContext;
  /** The goal the submit starts with; `request_run_goal` may override it once. */
  readonly runGoal: RunGoal;
  readonly harnessStrictness: HarnessContextStrictness;
  readonly thrashBumpActive: boolean;
  readonly submitModelId: string | undefined;
  readonly submitReliabilityTier: ModelReliabilityTier | undefined;
  readonly thrashAccumulator: ThrashStrictnessAccumulator | undefined;
  readonly onScaffoldProgress: (() => void) | undefined;
  readonly designSelections: readonly DesignSelection[];
  readonly attachmentEvidenceTargets: readonly AttachmentEvidenceTarget[];
  /** The workspace evidence store, already loaded into its ledger. */
  readonly evidence: { ledger: EvidenceLedger; store: WorkspaceEvidenceStore };
}

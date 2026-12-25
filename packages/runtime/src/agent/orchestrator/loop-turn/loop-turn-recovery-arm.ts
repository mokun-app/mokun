import type { TaskHarnessContext } from "../../greenfield-task-detection.js";
import {
  isRecoveryModeEvidenceLive,
  RECOVERY_MODE_CLASSIFICATION,
  shouldArmRecoveryMode
} from "../../policy/harness-strictness.js";
import {
  resolveRecoveryArmPrecedence,
  type RecoveryModeState
} from "../../policy/recovery/recovery-mode.js";

export type ArmRecoveryOutcome = "armed" | "steered" | "skipped";

export interface ArmRecoveryResult {
  outcome: ArmRecoveryOutcome;
  reason: string;
  servingClass: TaskHarnessContext["servingClass"];
  kind: RecoveryModeState["kind"];
  /** Requested mode — callers emit this as a structured control when steered. */
  mode: RecoveryModeState;
}

/**
 * Pure arming verdict for `LoopTurnContext.armRecoveryMode`. Consults
 * `RECOVERY_MODE_CLASSIFICATION` / `shouldArmRecoveryMode` so capable/hosted
 * cannot receive sticky fragile crutches, then evidence liveness, then
 * precedence against the currently active mode. The caller owns the write.
 */
export function decideRecoveryArm(input: {
  active: RecoveryModeState | null;
  mode: RecoveryModeState;
  servingClass: TaskHarnessContext["servingClass"];
}): ArmRecoveryResult {
  const { active, mode, servingClass } = input;
  const base = { servingClass, kind: mode.kind, mode };
  const row = RECOVERY_MODE_CLASSIFICATION[mode.kind];
  if (!shouldArmRecoveryMode(mode.kind, servingClass)) {
    return { outcome: "steered", reason: "armsOnCapable_false", ...base };
  }
  if (row.strictnessClass === "evidence_gated" && !isRecoveryModeEvidenceLive(mode)) {
    return { outcome: "skipped", reason: "evidence_not_live", ...base };
  }
  const precedence = resolveRecoveryArmPrecedence(active, mode.kind);
  if (precedence !== "replace") {
    return { outcome: "skipped", reason: precedence, ...base };
  }
  return { outcome: "armed", reason: row.strictnessClass, ...base };
}
